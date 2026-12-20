-- Optional structured scores keep the overall rating compatible with existing reviews.
ALTER TABLE care_reviews ADD COLUMN rating_detail TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(rating_detail));
