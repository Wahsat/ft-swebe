-- Extend SWEBE realtime invalidation to management, portal, wallet and shop data.
-- Broadcast payloads remain metadata-only; Android/web clients refetch via Worker APIs.
do $$
declare
  table_name text;
  target_tables text[] := array[
    'portal_settings',
    'staff_roles',
    'platform_admins',
    'profiles',
    'teams',
    'wallet_accounts',
    'wallet_transactions',
    'notifications',
    'audit_logs',
    'merchant_settings',
    'merchant_qris_profiles',
    'merchant_credentials',
    'merchants',
    'session_templates',
    'community_links',
    'shop_categories',
    'shop_products',
    'shop_orders',
    'shop_order_items'
  ];
begin
  foreach table_name in array target_tables loop
    if to_regclass('public.' || table_name) is not null then
      execute format('drop trigger if exists swebe_realtime_broadcast on public.%I', table_name);
      execute format(
        'create trigger swebe_realtime_broadcast after insert or update or delete on public.%I for each row execute function public.broadcast_swebe_table_change()',
        table_name
      );
    end if;
  end loop;
end;
$$;
