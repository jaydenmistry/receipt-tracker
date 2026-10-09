-- Category colours leave the reds, the warning amber and the accent blue.
-- Colours dropped from the palette move wherever they are used, so every
-- category can still be edited; colours that stay in the palette but moved
-- between preset categories change only on those categories and their
-- subcategories.
UPDATE "categories" SET "color" = m."new"
FROM (VALUES
  ('#dc2626', '#0f766e'),
  ('#e11d48', '#059669'),
  ('#be123c', '#7e22ce'),
  ('#b45309', '#8b5e3c'),
  ('#2563eb', '#c026d3'),
  ('#1d4ed8', '#0369a1')
) AS m("old", "new")
WHERE lower("categories"."color") = m."old";
--> statement-breakpoint
UPDATE "categories" AS c SET "color" = m."new"
FROM (VALUES
  ('travel', '#0d9488', '#0284c7'),
  ('gifts', '#c026d3', '#be185d')
) AS m("slug", "old", "new"), "categories" AS p
WHERE p."slug" = m."slug" AND (c."id" = p."id" OR c."parent_id" = p."id") AND lower(c."color") = m."old";
