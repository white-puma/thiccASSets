CREATE TABLE `asset` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`number` integer NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`asset_tag` text DEFAULT '' NOT NULL,
	`category_id` text,
	`status_id` text NOT NULL,
	`condition` text,
	`manufacturer` text DEFAULT '' NOT NULL,
	`brand` text DEFAULT '' NOT NULL,
	`model` text DEFAULT '' NOT NULL,
	`serial_number` text DEFAULT '' NOT NULL,
	`barcode` text DEFAULT '' NOT NULL,
	`tracking` text DEFAULT 'single' NOT NULL,
	`unit` text DEFAULT '' NOT NULL,
	`min_quantity` integer,
	`owner_id` text,
	`home_location_id` text,
	`currency` text NOT NULL,
	`purchase_date` text,
	`purchase_price` integer,
	`retailer` text DEFAULT '' NOT NULL,
	`current_value` integer,
	`replacement_value` integer,
	`warranty_until` text,
	`disposed_on` text,
	`disposal_value` integer,
	`notes` text DEFAULT '' NOT NULL,
	`search_text` text NOT NULL,
	`archived_at` integer,
	`deleted_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `category`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`status_id`) REFERENCES `status`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`home_location_id`) REFERENCES `location`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "asset_tracking_check" CHECK("asset"."tracking" in ('single', 'quantity'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `asset_number_idx` ON `asset` (`household_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `asset_tag_idx` ON `asset` (`household_id`,`asset_tag`) WHERE "asset"."asset_tag" <> '';--> statement-breakpoint
CREATE INDEX `asset_category_idx` ON `asset` (`category_id`);--> statement-breakpoint
CREATE INDEX `asset_status_idx` ON `asset` (`status_id`);--> statement-breakpoint
CREATE INDEX `asset_owner_idx` ON `asset` (`owner_id`);--> statement-breakpoint
CREATE INDEX `asset_home_idx` ON `asset` (`home_location_id`);--> statement-breakpoint
CREATE INDEX `asset_deleted_idx` ON `asset` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `category` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`parent_id` text,
	`name` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_id`) REFERENCES `category`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `category_household_idx` ON `category` (`household_id`);--> statement-breakpoint
CREATE INDEX `category_parent_idx` ON `category` (`parent_id`);--> statement-breakpoint
CREATE TABLE `co_owner` (
	`asset_id` text NOT NULL,
	`person_id` text NOT NULL,
	PRIMARY KEY(`asset_id`, `person_id`),
	FOREIGN KEY (`asset_id`) REFERENCES `asset`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `co_owner_person_idx` ON `co_owner` (`person_id`);--> statement-breakpoint
CREATE TABLE `location` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`parent_id` text,
	`type` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_id`) REFERENCES `location`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `location_household_idx` ON `location` (`household_id`);--> statement-breakpoint
CREATE INDEX `location_parent_idx` ON `location` (`parent_id`);--> statement-breakpoint
CREATE TABLE `status` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`name` text NOT NULL,
	`is_gone` integer DEFAULT false NOT NULL,
	`position` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `status_household_idx` ON `status` (`household_id`,`position`);--> statement-breakpoint
CREATE TABLE `stock` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`asset_id` text NOT NULL,
	`location_id` text,
	`quantity` integer NOT NULL,
	`spot` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`asset_id`) REFERENCES `asset`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`location_id`) REFERENCES `location`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "stock_quantity_check" CHECK("stock"."quantity" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stock_asset_location_idx` ON `stock` (`asset_id`,`location_id`);--> statement-breakpoint
CREATE INDEX `stock_location_idx` ON `stock` (`location_id`);--> statement-breakpoint
CREATE TABLE `tag` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`name` text NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tag_name_idx` ON `tag` (`household_id`,lower("name"));--> statement-breakpoint
CREATE TABLE `tagging` (
	`asset_id` text NOT NULL,
	`tag_id` text NOT NULL,
	PRIMARY KEY(`asset_id`, `tag_id`),
	FOREIGN KEY (`asset_id`) REFERENCES `asset`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tag`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tagging_tag_idx` ON `tagging` (`tag_id`);--> statement-breakpoint
ALTER TABLE `household` ADD `next_asset_number` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE INDEX `audit_log_target_idx` ON `audit_log` (`household_id`,`target_id`,`id`);