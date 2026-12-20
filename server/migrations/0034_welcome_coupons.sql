-- New accounts receive a small, transparent starter pack automatically.
-- Claims are created by the registration transaction in worker.mjs.
INSERT OR IGNORE INTO coupons(code,title,kind,value,min_amount_cents,max_discount_cents,total_limit,per_user_limit,starts_at,ends_at,status)
VALUES
  ('WELCOME_CARE_10','新用户上门照护首单立减 ¥10','fixed',1000,3000,1000,NULL,1,unixepoch(),unixepoch('now','+3650 days'),'active'),
  ('HOLIDAY_CARE_20','节假日照护立减 ¥20','fixed',2000,8000,2000,NULL,1,unixepoch(),unixepoch('now','+3650 days'),'active'),
  ('HOME_EXPERIENCE_9','家庭寄宿与猫咖 9 折','percent',90,10000,3000,NULL,1,unixepoch(),unixepoch('now','+3650 days'),'active');
