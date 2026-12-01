export function partialRefund(
  lineNet: number,
  quantity: number,
  alreadyReturned: number,
  returnedNow: number,
) {
  return Number(
    (BigInt(lineNet) * BigInt(alreadyReturned + returnedNow)) /
      BigInt(quantity) -
      (BigInt(lineNet) * BigInt(alreadyReturned)) / BigInt(quantity),
  );
}
