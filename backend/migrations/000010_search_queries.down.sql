-- 000010_search_queries.down.sql — drop the popular-search log table
-- (including its seed rows). Search itself keeps working; only the
-- "most searched" aggregation loses its data.
DROP TABLE IF EXISTS search_queries;
