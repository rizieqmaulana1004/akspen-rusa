-- Undo 000092: hapus paket hemat + langganan VO. Baris langganan
-- yang sudah dibayar ikut hilang bersama tabelnya — entitlement
-- audiobook per bab (adaptation_unlocks, jalur 1) tidak disentuh.
DROP TABLE IF EXISTS vo_subscriptions;
DROP TABLE IF EXISTS vo_subscription_plans;
DROP TABLE IF EXISTS adaptation_bundles;
