import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router, useForm, usePage } from '@inertiajs/react';
import { CrmFlashBanner } from '@/Components/Admin/CustomerCrm';

const inputClass = 'w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300';

function Field({ label, error, children }) {
  return <div><label className="block text-sm font-medium text-gray-700"><span className="block mb-1.5">{label}</span>{children}</label>{error && <p role="alert" className="text-red-500 text-xs mt-1">{error}</p>}</div>;
}

export default function CustomerForm({
  customer,
  returnTo = '/admin/customers',
  approvalRequired = false,
  canDelete: canDeleteProp,
}) {
  const { auth = {}, flash = {} } = usePage().props;
  const user = auth?.user;
  const isAdmin = Boolean(user?.is_super_admin || user?.role === 'admin');
  const canDelete = canDeleteProp ?? (user ? (isAdmin || (user.permissions || []).includes('customers.delete')) : true);

  const { data, setData, put, processing, errors } = useForm({
    name: customer.name || '', email: customer.email || '', phone: customer.phone || '',
    address: customer.address || '', city: customer.city || '', postal_code: customer.postal_code || '',
    is_active: customer.is_active ?? true,
    return_to: returnTo,
  });

  const submit = event => { event.preventDefault(); put(`/admin/customers/${customer.id}`); };
  const deleteCustomer = () => window.showConfirm(`Delete the account and account notes for "${customer.name}"? Existing orders will remain in order history.`, () => router.delete(`/admin/customers/${customer.id}`));

  return (
    <><Head title={`Edit Customer: ${customer.name}`} /><AdminLayout title="Edit Customer"><form onSubmit={submit} className="max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <a href={returnTo} className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1 w-fit">← Customer CRM</a>
        <a href={`/admin/customers/profiles/account-${customer.id}`} className="text-xs font-semibold text-orange-600 hover:underline">View full profile →</a>
      </div>
      <CrmFlashBanner flash={flash} />
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-gray-50">
          <div>
            <h2 className="font-semibold text-gray-900">Customer profile</h2>
            <p className="text-xs text-gray-500 mt-1">
              Update customer contact and delivery details.
              {customer.registered_at_formatted && ` Joined ${customer.registered_at_formatted}.`}
              {customer.username && ` @${customer.username}.`}
            </p>
            {customer.email_verified === false && (
              <p className="text-xs text-rose-700 mt-1">Email OTP verification has not been completed yet.</p>
            )}
            {approvalRequired && (
              <p className="text-xs text-amber-700 mt-1">Account approval is enabled: activating allows this customer to sign in.</p>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer shrink-0"><input type="checkbox" checked={data.is_active} onChange={event => setData('is_active', event.target.checked)} className="h-4 w-4 accent-orange-500 rounded" />Active account</label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4"><Field label="Name" error={errors.name}><input value={data.name} onChange={event => setData('name', event.target.value)} className={inputClass} required /></Field><Field label="Email" error={errors.email}><input type="email" value={data.email} onChange={event => setData('email', event.target.value)} className={inputClass} required /></Field><Field label="Phone" error={errors.phone}><input value={data.phone} onChange={event => setData('phone', event.target.value)} className={inputClass} /></Field><Field label="Postal code" error={errors.postal_code}><input value={data.postal_code} onChange={event => setData('postal_code', event.target.value)} className={inputClass} /></Field></div>
        <Field label="Address" error={errors.address}><input value={data.address} onChange={event => setData('address', event.target.value)} className={inputClass} /></Field><Field label="City" error={errors.city}><input value={data.city} onChange={event => setData('city', event.target.value)} className={inputClass} /></Field>
      </div>
      <div className="flex flex-wrap items-center gap-3"><button disabled={processing} className="px-5 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-semibold rounded-xl">{processing ? 'Saving…' : 'Save changes'}</button>{canDelete && <button type="button" onClick={deleteCustomer} className="px-4 py-2.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-sm font-medium rounded-xl">Delete customer</button>}</div>
    </form></AdminLayout></>
  );
}
