/** Rounds a rupee amount to paise (2 decimals), avoiding float drift such as 0.1 + 0.2. */
const roundMoney = (amount) => Math.round((Number(amount) + Number.EPSILON) * 100) / 100;

/** Converts rupees to integer paise, the unit Razorpay amounts use. */
const toPaise = (amount) => Math.round(Number(amount) * 100);

module.exports = { roundMoney, toPaise };
