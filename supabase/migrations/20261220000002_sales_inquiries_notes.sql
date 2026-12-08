-- Admin portal → Sales Messages: internal notes on a sales message (what the team did about it). Platform admins
-- write them through POST /api/v1/admin/sales/:id/status as their own session (update policy from 20261220000001).
alter table sales_inquiries add column if not exists notes text check (notes is null or length(notes) <= 5000);
