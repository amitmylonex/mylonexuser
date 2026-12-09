import type { Supplier } from '../../shared/session/portal-api'
import SupplierDashboard from './SupplierDashboard'
import { SupplierInquiries } from './InquiryPages'
import SupplierAccount from './SupplierAccount'
import SupplierWorkspace from './SupplierWorkspace'

export default function SupplierPortal({ account, path }: { account: Supplier; path: string }) {
  if (path === '/supplier/profile') return <SupplierAccount />
  if (['/supplier/catalog', '/supplier/orders'].includes(path) && account.supplierProfile?.status === 'APPROVED') return <SupplierWorkspace key={path} kind={path.endsWith('catalog') ? 'catalog' : 'orders'} />
  if (path.startsWith('/supplier/inquiries') && account.supplierProfile?.status === 'APPROVED') {
    return <SupplierInquiries id={path.split('/')[3]} />
  }
  return <SupplierDashboard account={account} />
}
