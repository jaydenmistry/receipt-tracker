ALTER TABLE "receipts" ADD COLUMN "fees_cents" integer;--> statement-breakpoint
-- Shipping and fees that were read as things bought, where the numbers show they came on top of the subtotal.
WITH fee AS (
  SELECT l.id, l.receipt_id, l.total_cents
  FROM line_items l
  JOIN receipts r ON r.id = l.receipt_id
  WHERE r.deleted_at IS NULL
    AND r.status IN ('filed', 'needs_review')
    AND r.split_mode IS DISTINCT FROM 'item'
    AND l.total_cents > 0
    AND NOT l.returned
    AND l.description ~* '\m(shipping|postage|courier|handling|delivery|surcharge|fees?)\M'
    AND r.subtotal_cents + coalesce(r.tax_cents, 0) + coalesce(r.tip_cents, 0) + l.total_cents = r.total_cents
    AND (SELECT sum(o.total_cents) FROM line_items o WHERE o.receipt_id = r.id AND o.id <> l.id) = r.subtotal_cents
    AND NOT EXISTS (SELECT 1 FROM line_items b WHERE b.return_of_line_id = l.id)
), moved AS (
  UPDATE receipts r
  SET fees_cents = fee.total_cents,
      review_reasons = array_remove(r.review_reasons, 'totals_mismatch'),
      status = CASE WHEN r.review_reasons = ARRAY['totals_mismatch'] THEN 'filed' ELSE r.status END,
      updated_at = now()
  FROM fee
  WHERE r.id = fee.receipt_id
)
DELETE FROM line_items WHERE id IN (SELECT id FROM fee);
