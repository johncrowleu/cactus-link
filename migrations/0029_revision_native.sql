CREATE TABLE revision_preparation (
 revision_id TEXT PRIMARY KEY REFERENCES revisions(id), status TEXT NOT NULL DEFAULT 'open' CHECK(status IN('open','building','ready','reassigning')),
 next_group TEXT NOT NULL DEFAULT '', next_key TEXT NOT NULL DEFAULT '', next_number INTEGER NOT NULL DEFAULT 1, next_assignment INTEGER NOT NULL DEFAULT 1,
 roster TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(roster)), roster_saved INTEGER NOT NULL DEFAULT 0 CHECK(roster_saved IN(0,1)), weights TEXT NOT NULL DEFAULT '[1,1,1]' CHECK(json_valid(weights)),
 load TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(load)), version INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE revision_virtual_warehouses (
 id TEXT PRIMARY KEY, revision_id TEXT NOT NULL REFERENCES revision_preparation(revision_id), name TEXT NOT NULL,
 group_id TEXT NOT NULL, UNIQUE(revision_id,name)
);
CREATE INDEX rev_warehouse_group ON revision_virtual_warehouses(revision_id,group_id,id);
CREATE TABLE revision_input_rows (
 warehouse_id TEXT NOT NULL REFERENCES revision_virtual_warehouses(id), row_no INTEGER NOT NULL CHECK(row_no>0),
 product_key TEXT NOT NULL, name TEXT NOT NULL, variant TEXT NOT NULL, expected INTEGER NOT NULL,
 PRIMARY KEY(warehouse_id,row_no)
);
CREATE INDEX rev_input_product ON revision_input_rows(warehouse_id,product_key);
CREATE TABLE revision_section_groups (
 section_id TEXT PRIMARY KEY REFERENCES sections(id), group_id TEXT NOT NULL REFERENCES revision_virtual_warehouses(id), group_name TEXT NOT NULL
);
UPDATE app_meta SET value='29' WHERE key='schema_version';
CREATE TABLE revision_round_metrics (
 section_id TEXT NOT NULL REFERENCES sections(id), slot TEXT NOT NULL, employee TEXT NOT NULL REFERENCES employees(id),
 positions INTEGER NOT NULL, units INTEGER NOT NULL, PRIMARY KEY(section_id,slot)
);
CREATE TABLE revision_final_rows (
 section_id TEXT NOT NULL REFERENCES sections(id), item_key TEXT NOT NULL, name TEXT NOT NULL, variant TEXT NOT NULL,
 expected INTEGER NOT NULL, first INTEGER NOT NULL, second INTEGER NOT NULL, checked INTEGER, arbitration INTEGER, fact INTEGER NOT NULL,
 outside INTEGER NOT NULL CHECK(outside IN(0,1)), family TEXT NOT NULL, PRIMARY KEY(section_id,item_key)
);
CREATE TABLE revision_final_metrics (
 section_id TEXT PRIMARY KEY REFERENCES sections(id), positions INTEGER NOT NULL, units INTEGER NOT NULL,
 plus_positions INTEGER NOT NULL, plus_units INTEGER NOT NULL, minus_positions INTEGER NOT NULL, minus_units INTEGER NOT NULL,
 first_errors INTEGER NOT NULL, first_error_units INTEGER NOT NULL, second_errors INTEGER NOT NULL, second_error_units INTEGER NOT NULL
);
CREATE INDEX rev_final_section ON revision_final_rows(section_id,item_key);

CREATE TABLE revision_notices (
 key TEXT NOT NULL, employee TEXT NOT NULL REFERENCES employees(id), title TEXT NOT NULL, destination TEXT NOT NULL,
 created TEXT NOT NULL, revision_id TEXT NOT NULL REFERENCES revisions(id), PRIMARY KEY(key,employee)
);
CREATE INDEX revision_notices_employee ON revision_notices(employee,created);
CREATE INDEX native_sections_stage ON sections(revision_id,stage,number);

-- A pooled physical group has exactly one canonical counting sheet per product.
CREATE TABLE revision_product_claims (
 group_id TEXT NOT NULL REFERENCES revision_virtual_warehouses(id), product_key TEXT NOT NULL,
 section_id TEXT NOT NULL REFERENCES sections(id), PRIMARY KEY(group_id,product_key)
);
CREATE INDEX rev_product_claim_section ON revision_product_claims(section_id);
