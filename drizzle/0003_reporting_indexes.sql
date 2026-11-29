CREATE INDEX orders_fulfilled_date ON orders(fulfilled_at) WHERE status='FULFILLED';
CREATE INDEX returns_date ON returns(created_at);
CREATE INDEX payments_date ON payments(confirmed_at);
CREATE INDEX refunds_date ON refunds(created_at);
