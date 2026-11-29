CREATE TABLE `mcp_owner_authorization_challenges` (
	`challenge` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`installation_id` text NOT NULL,
	`origin` text NOT NULL,
	`release_id` text NOT NULL,
	`catalog_digest` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`used` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "mcp_owner_authorization_challenge_used" CHECK(used IN (0,1)),
	CONSTRAINT "mcp_owner_authorization_challenge_expiry" CHECK(expires_at=created_at+120000),
	CONSTRAINT "mcp_owner_authorization_challenge_digest" CHECK(length(catalog_digest)=64)
);
--> statement-breakpoint
CREATE TABLE `mcp_owner_authorizations` (
	`authorization_id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`installation_id` text NOT NULL,
	`origin` text NOT NULL,
	`release_id` text NOT NULL,
	`catalog_digest` text NOT NULL,
	`risk_scope` text NOT NULL,
	`credential_id` text NOT NULL,
	`challenge` text NOT NULL,
	`evidence` text NOT NULL,
	`authorized_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	CONSTRAINT "mcp_owner_authorizations_scope" CHECK(risk_scope='R1,R2'),
	CONSTRAINT "mcp_owner_authorizations_expiry" CHECK(expires_at=authorized_at+432000000),
	CONSTRAINT "mcp_owner_authorizations_digest" CHECK(length(catalog_digest)=64)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_owner_authorizations_challenge_unique` ON `mcp_owner_authorizations` (`challenge`);--> statement-breakpoint
CREATE INDEX `mcp_owner_authorizations_active` ON `mcp_owner_authorizations` (`owner_id`,`installation_id`,`expires_at`);