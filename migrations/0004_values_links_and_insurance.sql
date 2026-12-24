CREATE TABLE `asset_link` (
	`id` text PRIMARY KEY NOT NULL,
	`asset_id` text NOT NULL,
	`other_id` text NOT NULL,
	`kind` text NOT NULL,
	FOREIGN KEY (`asset_id`) REFERENCES `asset`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`other_id`) REFERENCES `asset`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "asset_link_self_check" CHECK("asset_link"."asset_id" <> "asset_link"."other_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `asset_link_pair_idx` ON `asset_link` (`asset_id`,`other_id`);--> statement-breakpoint
CREATE INDEX `asset_link_other_idx` ON `asset_link` (`other_id`);--> statement-breakpoint
CREATE TABLE `insured_asset` (
	`policy_id` text NOT NULL,
	`asset_id` text NOT NULL,
	PRIMARY KEY(`policy_id`, `asset_id`),
	FOREIGN KEY (`policy_id`) REFERENCES `policy`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`asset_id`) REFERENCES `asset`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `insured_asset_asset_idx` ON `insured_asset` (`asset_id`);--> statement-breakpoint
CREATE TABLE `not_copy` (
	`asset_id` text NOT NULL,
	`other_id` text NOT NULL,
	PRIMARY KEY(`asset_id`, `other_id`),
	FOREIGN KEY (`asset_id`) REFERENCES `asset`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`other_id`) REFERENCES `asset`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `not_copy_other_idx` ON `not_copy` (`other_id`);--> statement-breakpoint
CREATE TABLE `policy` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`name` text NOT NULL,
	`insurer` text DEFAULT '' NOT NULL,
	`number` text DEFAULT '' NOT NULL,
	`contact` text DEFAULT '' NOT NULL,
	`covers` text NOT NULL,
	`location_id` text,
	`currency` text NOT NULL,
	`sum_insured` integer,
	`excess` integer,
	`premium` integer,
	`renews_on` text,
	`notes` text DEFAULT '' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`location_id`) REFERENCES `location`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `policy_household_idx` ON `policy` (`household_id`);--> statement-breakpoint
CREATE INDEX `policy_location_idx` ON `policy` (`location_id`);--> statement-breakpoint
CREATE TABLE `valuation` (
	`id` text PRIMARY KEY NOT NULL,
	`asset_id` text NOT NULL,
	`day` text NOT NULL,
	`amount` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`asset_id`) REFERENCES `asset`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `valuation_asset_day_idx` ON `valuation` (`asset_id`,`day`);--> statement-breakpoint
ALTER TABLE `asset` ADD `depreciation` text;--> statement-breakpoint
-- What assets are said to be worth becomes the first entry of their list of values.
INSERT INTO `valuation` (`id`, `asset_id`, `day`, `amount`)
SELECT lower(hex(randomblob(16))), `id`, date(`updated_at` / 1000, 'unixepoch'), `current_value`
FROM `asset` WHERE `current_value` IS NOT NULL;
