CREATE TABLE `saved_view` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`filters` text NOT NULL,
	`shared` integer DEFAULT false NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `saved_view_household_idx` ON `saved_view` (`household_id`);--> statement-breakpoint
CREATE TABLE `share` (
	`id` text PRIMARY KEY NOT NULL,
	`membership_id` text NOT NULL,
	`asset_id` text,
	`location_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`membership_id`) REFERENCES `membership`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`asset_id`) REFERENCES `asset`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`location_id`) REFERENCES `location`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "share_target_check" CHECK(("share"."asset_id" is null) <> ("share"."location_id" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `share_asset_idx` ON `share` (`membership_id`,`asset_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `share_location_idx` ON `share` (`membership_id`,`location_id`);--> statement-breakpoint
CREATE INDEX `share_by_asset_idx` ON `share` (`asset_id`);--> statement-breakpoint
CREATE INDEX `share_by_location_idx` ON `share` (`location_id`);--> statement-breakpoint
ALTER TABLE `asset` ADD `added_by` text REFERENCES user(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `asset` ADD `private_to` text REFERENCES user(id) ON DELETE cascade;--> statement-breakpoint
CREATE INDEX `asset_private_idx` ON `asset` (`private_to`) WHERE "asset"."private_to" is not null;--> statement-breakpoint
ALTER TABLE `audit_log` ADD `private_to` text REFERENCES user(id) ON DELETE cascade;--> statement-breakpoint
-- Whoever added something may make it private. Until now only its history said who that was.
UPDATE `asset` SET `added_by` = (
	SELECT `actor_user_id` FROM `audit_log`
	WHERE `audit_log`.`household_id` = `asset`.`household_id`
		AND `audit_log`.`target_id` = `asset`.`id`
		AND `audit_log`.`action` = 'asset.created'
	LIMIT 1
);
