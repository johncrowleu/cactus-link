-- Per-revision price lists and auditable accounting amendments. Submitted counts stay immutable.
CREATE TABLE revision_price_types (
 id TEXT PRIMARY KEY, revision_id TEXT NOT NULL REFERENCES revisions(id), name TEXT NOT NULL, name_key TEXT NOT NULL,
 UNIQUE(revision_id,name_key)
);
CREATE INDEX rv_price_types_rev ON revision_price_types(revision_id);
CREATE TABLE revision_price_values (
 type_id TEXT NOT NULL REFERENCES revision_price_types(id), product_key TEXT NOT NULL,
 name TEXT NOT NULL, variant TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents BETWEEN 0 AND 1000000000),
 PRIMARY KEY(type_id,product_key)
);
CREATE TABLE revision_expected_amendments (
 position_id TEXT PRIMARY KEY REFERENCES positions(id), expected INTEGER NOT NULL CHECK(expected BETWEEN -1000000000000 AND 1000000000000),
 author TEXT NOT NULL REFERENCES employees(id), changed TEXT NOT NULL
);
CREATE INDEX rv_price_product ON revision_price_values(product_key);
UPDATE app_meta SET value='45' WHERE key='schema_version';
