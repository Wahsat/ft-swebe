-- Persist the selected checkout rail on gateway and FT 5K transactions.
alter table public.payments
  add column if not exists payment_method text not null default 'qris_all_payment';
alter table public.payments
  drop constraint if exists payments_payment_method_check;
alter table public.payments
  add constraint payments_payment_method_check
  check (payment_method in ('qris_all_payment','dana_app'));

alter table public.payment_transactions
  add column if not exists payment_method text not null default 'qris_all_payment';
alter table public.payment_transactions
  drop constraint if exists payment_transactions_payment_method_check;
alter table public.payment_transactions
  add constraint payment_transactions_payment_method_check
  check (payment_method in ('qris_all_payment','dana_app'));
