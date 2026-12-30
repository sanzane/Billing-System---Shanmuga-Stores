export interface NavItem { path: string; label: string; icon: string; blurb: string }

export const NAV: NavItem[] = [
  { path: '/', label: 'Dashboard', icon: 'home', blurb: 'Today at a glance' },
  { path: '/billing', label: 'New Billing', icon: 'bill', blurb: 'Create and print a customer bill' },
  { path: '/sales', label: 'Sales History', icon: 'history', blurb: 'Find, view and reprint past invoices' },
  { path: '/products', label: 'Products & Inventory', icon: 'box', blurb: 'Items, prices, units and stock' },
  { path: '/payments', label: 'Payments', icon: 'wallet', blurb: 'Money received and paid' },
  { path: '/expenses', label: 'Expenses', icon: 'receipt', blurb: 'Day-to-day business expenses' },
  { path: '/reports', label: 'Reports', icon: 'chart', blurb: 'Sales, stock, GST and profit reports' },
  { path: '/settings', label: 'Settings & Backup', icon: 'cog', blurb: 'Company details, printing and backups' }
]
