"""Exercise two explicitly configured, private validation installations.
Credentials are accepted only over stdin and are never written to the report.
The target must be empty; this script never deletes transactional records.
"""
import concurrent.futures,hashlib,importlib.util,json,pathlib,secrets,sys,time,urllib.error,urllib.parse,urllib.request,uuid

def main(config):
    module_path=pathlib.Path(__file__).resolve().parents[1]/'scripts/store-transfer.py'
    spec=importlib.util.spec_from_file_location('microstore_transfer',module_path);transfer=importlib.util.module_from_spec(spec);spec.loader.exec_module(transfer)
    for endpoint in (config['source'],config['target']):
        transfer.secure_origin(endpoint['url'])
    opener=urllib.request.build_opener(transfer.DirectOnly())
    source=config['source'];target=config['target'];origin=source['url'].rstrip('/');owner_password=config['password'];report={'checks':[]};started=time.monotonic()
    def call(path,body=None,session='',method=None,endpoint=source,raw=None,idem=None,request_origin=None,ops=False):
        base=endpoint['url'].rstrip('/');headers={'Origin':request_origin or base,'Idempotency-Key':idem or str(uuid.uuid4())}
        if endpoint.get('site_token'):headers['OAI-Sites-Authorization']='Bearer '+endpoint['site_token']
        if session:headers['Cookie']=session
        if ops:headers['X-Microstore-Operations']=endpoint['operations_secret']
        payload=None
        if raw is not None:payload=raw;headers['Content-Type']='image/png'
        elif body is not None:payload=json.dumps(body).encode();headers['Content-Type']='application/json'
        request=urllib.request.Request(base+'/api/v1'+path,data=payload,headers=headers,method=method or ('POST' if payload is not None else 'GET'))
        try:
            response=opener.open(request,timeout=180)
            payload=response.read();status=response.status;response_headers=response.headers
        except urllib.error.HTTPError as error:
            payload=error.read();status=error.code;response_headers=error.headers
        try:data=json.loads(payload)
        except Exception:data=payload
        return status,data,response_headers
    def checked(label,result,status=200):
        actual,data,headers=result
        if actual!=status:raise RuntimeError(label+': expected '+str(status)+', received '+str(actual)+' ('+str(data if isinstance(data,dict) else 'non-JSON response')+')')
        report['checks'].append(label);return data,headers
    def collect(path,session='',endpoint=source):
        output=[];cursor=None
        while True:
            separator='&' if '?' in path else '?';suffix=separator+'cursor='+urllib.parse.quote(cursor,safe='') if cursor else ''
            data,headers=checked('Read paginated list',call(path+suffix,session=session,endpoint=endpoint))
            output.extend(data);cursor=headers.get('X-Next-Cursor')
            if not cursor:return output
    state,_=checked('Validation store is reachable',call('/auth/status'))
    if state['configured']:raise RuntimeError('Validation source is already configured; use a new isolated source or a documented resume plan.')
    checked('Create validation owner',call('/auth/setup',{'token':config['setup_token'],'name':'Validation Owner','email':'validation-owner@example.invalid','password':owner_password,'store_name':'Validation commerce'}))
    login_started=time.monotonic();_,headers=checked('Owner login on hosted Worker',call('/auth/login',{'email':'validation-owner@example.invalid','password':owner_password}));owner=headers.get('Set-Cookie').split(';')[0];report['hosted_login_seconds']=round(time.monotonic()-login_started,3)
    current,_=checked('Read store configuration',call('/admin/config',session=owner))
    checked('Configure merchant operation',call('/admin/config',{'name':'Validation commerce','whatsapp':'59170000000','address':'Validation address, La Paz','hours':'Validation hours','privacy':'Validation-only privacy text.','terms':'Validation-only purchase terms.','primary_color':'#23634c','version':current['version'],'pickup_enabled':True,'delivery_enabled':True,'payment_cash':True,'payment_transfer':True,'payment_qr':True,'maintenance_mode':False,'pending_expiry_hours':48},session=owner,method='PATCH'))
    rows=[{'name':'Validation item '+str(i).zfill(3),'sku':'VALID-'+str(i).zfill(3),'attributes':'Unique','price':1000,'cost':500,'initial_stock':50,'minimum':2} for i in range(100)]
    preview,_=checked('Validate 100-row import without writing',call('/admin/imports/products/preview',{'rows':rows},owner));assert preview['valid']
    checked('Commit 100 products atomically',call('/admin/imports/products/commit',{'rows':rows},owner))
    catalog=collect('/admin/products?limit=17',owner);assert len(catalog)==100;report['imported_products']=len(catalog)
    products={p['sku']:p for p in catalog}
    checked('Open owner cash session',call('/admin/cash/sessions',{'register_name':'Validation owner register','opening':10000},owner))
    seller_sessions=[]
    for i in range(2):
        email=f'validation-seller-{i}@example.invalid'
        checked('Create isolated cashier',call('/admin/team',{'name':f'Validation cashier {i}','email':email,'password':owner_password,'role':'SELLER'},owner))
        _,h=checked('Cashier login',call('/auth/login',{'email':email,'password':owner_password}));session=h.get('Set-Cookie').split(';')[0];seller_sessions.append(session)
        checked('Open distinct cashier register',call('/admin/cash/sessions',{'register_name':f'Validation register {i}','opening':10000},session))
    last,_=checked('Create last-unit product',call('/admin/products',{'name':'Last unit concurrency fixture','description':'Validation-only data','category_id':None,'published':True,'variants':[{'sku':'LAST-UNIT','attributes':'Unique','price':1999,'cost':1000,'minimum':1,'initial_stock':1}]},owner),201)
    last_variant=next(p for p in collect('/admin/products',owner) if p['sku']=='LAST-UNIT')
    def sale(session,idem=None):return call('/pos/checkout',{'items':[{'variant_id':last_variant['id'],'quantity':1,'expected_price':1999}],'method':'CASH','received':2000,'verified':False,'discount':0},session,idem=idem)
    concurrency_started=time.monotonic()
    with concurrent.futures.ThreadPoolExecutor(max_workers=20) as pool:results=list(pool.map(sale,[seller_sessions[i%2] for i in range(20)]))
    successes=[r for r in results if r[0]==201];conflicts=[r for r in results if r[0]==409]
    if len(successes)!=1 or len(conflicts)!=19:raise RuntimeError('Concurrent last-unit sale did not produce exactly one success and nineteen conflicts: '+str([r[0] for r in results]))
    report['concurrency']={'requests':20,'cashiers':2,'successful_sales':1,'conflicts':19,'seconds':round(time.monotonic()-concurrency_started,3)};report['checks'].append('Twenty hosted requests / two cashiers / one unit reconcile')
    updated=next(p for p in collect('/admin/products',owner) if p['sku']=='LAST-UNIT');assert updated['on_hand']==0 and updated['reserved']==0
    first=products['VALID-000'];second=products['VALID-001'];items=[{'variant_id':first['id'],'quantity':2,'expected_price':1000},{'variant_id':second['id'],'quantity':1,'expected_price':1000}]
    quote,_=checked('Server-side checkout quote',call('/public/quote',{'items':items,'delivery_type':'PICKUP'}));assert quote['total']==3000
    key=str(uuid.uuid4());online={'items':items,'customer':{'name':'Validation customer','phone':'70000000'},'delivery_type':'PICKUP','address':'','notes':'Validation request'}
    order,_=checked('Persist online request before WhatsApp URL',call('/public/orders',online,idem=key),201)
    retry,_=checked('Retry returns the same online request',call('/public/orders',online,idem=key));assert retry['id']==order['id']
    current=next(p for p in collect('/admin/products',owner) if p['id']==first['id']);assert current['on_hand']==50 and current['reserved']==0
    def transition(status):
        detail,_=checked('Read order before transition',call('/admin/orders/'+order['id'],session=owner))
        return checked('Transition '+status,call('/admin/orders/'+order['id']+'/transition',{'status':status,'version':detail['version'],'reason':'Hosted validation'},owner))
    transition('CONFIRMED');current=next(p for p in collect('/admin/products',owner) if p['id']==first['id']);assert current['on_hand']==50 and current['reserved']==2
    transition('READY');checked('Bank QR requires manual payment confirmation',call('/admin/orders/'+order['id']+'/payments',{'method':'BANK_QR','verified':True,'reference':'VALIDATION-'+str(uuid.uuid4())},owner));transition('FULFILLED')
    detail,_=checked('Read fulfilled order',call('/admin/orders/'+order['id'],session=owner));line=next(i for i in detail['items'] if i['variant_id']==first['id'])
    returned,_=checked('Partial resellable return',call('/admin/orders/'+order['id']+'/returns',{'item_id':line['id'],'quantity':1,'restock':True,'reason':'Validation resellable return'},owner));assert returned['status']=='REFUND_PENDING'
    checked('Independent manual bank refund',call('/admin/returns/'+returned['id']+'/refund',{'method':'BANK_TRANSFER','verified':True},owner))
    damaged,_=checked('Damaged return does not restock',call('/admin/orders/'+order['id']+'/returns',{'item_id':line['id'],'quantity':1,'restock':False,'reason':'Validation damaged return'},owner))
    checked('Record cash refund in owner register',call('/admin/returns/'+damaged['id']+'/refund',{'method':'CASH','verified':True},owner))
    checked('Reject return above original quantity',call('/admin/orders/'+order['id']+'/returns',{'item_id':line['id'],'quantity':1,'restock':True,'reason':'Validation excess return'},owner),409)
    current=next(p for p in collect('/admin/products',owner) if p['id']==first['id']);assert current['on_hand']==49 and current['reserved']==0
    supplier,_=checked('Create supplier',call('/admin/suppliers',{'name':'Validation supplier','phone':'70000000','notes':'Validation'},owner))
    purchase,_=checked('Create multi-line purchase',call('/admin/purchases',{'supplier_id':supplier['id'],'items':[{'variant_id':first['id'],'quantity':5,'cost':700},{'variant_id':second['id'],'quantity':3,'cost':500}]},owner))
    purchased=next(p for p in collect('/admin/purchases',owner) if p['id']==purchase['id']);purchase_line=next(i for i in purchased['items'] if i['variant_id']==first['id']);receipt_body={'item_id':purchase_line['id'],'quantity':2,'cost':700};receipt_key=str(uuid.uuid4())
    received,_=checked('Receive first partial purchase',call('/admin/purchases/'+purchase['id']+'/receive',receipt_body,owner,idem=receipt_key));replayed,_=checked('Partial receipt retry does not duplicate stock',call('/admin/purchases/'+purchase['id']+'/receive',receipt_body,owner,idem=receipt_key));assert received['id']==replayed['id']
    checked('Receive remaining quantity once',call('/admin/purchases/'+purchase['id']+'/receive',{**receipt_body,'quantity':3},owner));checked('Reject over-receipt',call('/admin/purchases/'+purchase['id']+'/receive',receipt_body,owner),409)
    expense,_=checked('Record paid cash operating expense',call('/admin/expenses',{'description':'Validation expense','category':'Other','amount':500,'method':'CASH','paid':True,'incurred_on':'2026-11-10'},owner))
    registers=collect('/admin/cash/sessions',owner);cash=next(s for s in registers if s['register_name']=='Validation owner register');assert cash['current_expected']==8500
    checked('Close counted cash with zero difference',call('/admin/cash/sessions/'+cash['id']+'/close',{'counted':8500,'reason':'Hosted validation exact count'},owner))
    checked('Reject cash sale after close',call('/pos/checkout',{'items':[{'variant_id':second['id'],'quantity':1,'expected_price':1000}],'method':'CASH','received':1000,'verified':False,'discount':0},owner),409)
    for path in ['/admin/reports','/admin/audit','/admin/exports/orders']:
        checked('Seller is denied restricted API',call(path,session=seller_sessions[0]),403)
    checked('Reject cross-origin mutation',call('/admin/categories',{'name':'Forbidden origin'},owner,request_origin='https://evil.example'),403)
    # Use the application's own processed PNG icon as a raster fixture.
    png=(pathlib.Path(__file__).resolve().parents[1]/'public/icon-192.png').read_bytes()
    uploaded,_=checked('Decode and re-encode product image on hosted Worker',call('/admin/products/'+first['product_id']+'/images',session=owner,raw=png))
    checked('Store private expense attachment',call('/admin/expenses/'+expense['id']+'/attachments',session=owner,raw=png))
    checked('Read public product image',call('/public/images/'+uploaded['key']))
    checked('Private image endpoint denies anonymous access',call('/admin/images/'+uploaded['key']),401)
    reconciliation,_=checked('Hosted ledger and reservation integrity',call('/admin/integrity',session=owner));assert reconciliation['ok']
    report['source_integrity']=reconciliation
    # Reuse the operational transfer implementation, including complete media copies.
    restore_started=time.monotonic();backup=transfer.request(source,'/operations/backup',{});snapshot=transfer.request(source,'/operations/backups/'+backup['id']+'/download',binary=True);manifest=transfer.request(source,'/operations/backups/'+backup['id']+'/manifest')
    restoration=transfer.request(target,'/operations/restore/start',{'snapshot':snapshot.decode(),'expected_source':manifest['source_installation'],'supports_parts':True});job=restoration['job_id']
    for entry in manifest['media']:
        content=transfer.request(source,'/operations/backups/'+backup['id']+'/media?key='+urllib.parse.quote(entry['key'],safe=''),binary=True)
        assert len(content)==entry['size'] and hashlib.sha256(content).hexdigest()==entry['checksum']
        transfer.request(target,'/operations/restore/'+job+'/media?key='+urllib.parse.quote(entry['key'],safe=''),content)
    while not transfer.request(target,'/operations/restore/'+job+'/step',{})['done']:pass
    finish=transfer.request(target,'/operations/restore/'+job+'/finish',{});assert finish['integrity']['ok']
    _,restored_headers=checked('Restored owner can log in',call('/auth/login',{'email':'validation-owner@example.invalid','password':owner_password},endpoint=target));restored_owner=restored_headers.get('Set-Cookie').split(';')[0]
    restored_catalog=collect('/admin/products',restored_owner,endpoint=target);assert len(restored_catalog)==101
    restored_config,_=checked('Restoration ends in maintenance mode',call('/admin/config',session=restored_owner,endpoint=target));assert restored_config['maintenance_mode']==1
    checked('Restored product image remains readable',call('/public/images/'+uploaded['key'],endpoint=target))
    report['restore']={'integrity':finish['integrity'],'products':len(restored_catalog),'media_objects':len(manifest['media']),'seconds':round(time.monotonic()-restore_started,3),'owner_login':True,'target_maintenance_mode':True,'source_installation':manifest['source_installation']}
    report['total_seconds']=round(time.monotonic()-started,3);report['result']='PASSED'
    destination=pathlib.Path(config['report']);destination.parent.mkdir(parents=True,exist_ok=True);destination.write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2))

if __name__=='__main__':
    import subprocess
    if sys.stdin.isatty():subprocess.run(['stty','-echo'])
    print('Ready for hosted validation JSON on stdin (input is hidden).',flush=True)
    try:main(json.loads(sys.stdin.readline()))
    except Exception as error:print(type(error).__name__+': '+str(error),file=sys.stderr);sys.exit(1)
    finally:
        if sys.stdin.isatty():subprocess.run(['stty','echo'])
