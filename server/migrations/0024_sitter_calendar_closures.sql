-- A saved day with no slots is an explicit temporary closure.
ALTER TABLE sitter_availability ADD COLUMN reason TEXT NOT NULL DEFAULT '' CHECK(length(reason)<=120);
