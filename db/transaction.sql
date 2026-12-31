-- TASK 4
BEGIN;
SELECT bill_id, balance_due, status
FROM bills
WHERE bill_id = 2
FOR UPDATE;

INSERT INTO payments (bill_id, amount_paid, method, reference_code)
VALUES (2, 500.00, 'Mobile Money', 'PAY-2026-0002-GH500');

UPDATE bills
SET amount_paid = amount_paid + 500.00,
    balance_due = balance_due - 500.00,
    status = CASE WHEN balance_due - 500.00 = 0 THEN 'Paid' ELSE 'Partially Paid' END
WHERE bill_id = 2
  AND balance_due >= 500.00;
COMMIT;
