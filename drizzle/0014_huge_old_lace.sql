CREATE TABLE `mcp_schema_installation` (
	`id` integer PRIMARY KEY NOT NULL,
	`manifest_version` integer NOT NULL,
	`manifest_digest` text NOT NULL,
	`installed_at` integer NOT NULL,
	`installed_by` text NOT NULL,
	CONSTRAINT "mcp_schema_installation_singleton" CHECK(id=1),
	CONSTRAINT "mcp_schema_installation_version" CHECK(manifest_version>0),
	CONSTRAINT "mcp_schema_installation_digest" CHECK(length(manifest_digest)=64)
);
