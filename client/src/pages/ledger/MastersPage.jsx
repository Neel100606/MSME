import MasterPage from './MasterPage';

export const customerConfig = {
  title: 'Customers',
  singular: 'customer',
  path: 'customers',
  columns: ['name', 'phone', 'email'],
  fields: [
    { name: 'name', label: 'Name', required: true },
    { name: 'phone', label: 'Phone' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'gstin', label: 'GSTIN' },
  ],
};

export const materialConfig = {
  title: 'Materials & products',
  singular: 'material',
  path: 'materials',
  columns: ['name', 'unit'],
  fields: [
    { name: 'name', label: 'Name', required: true },
    { name: 'unit', label: 'Unit (kg, pcs, m…)', required: true },
  ],
};

export const expenseCategoryConfig = {
  title: 'Expense categories',
  singular: 'category',
  path: 'expense-categories',
  columns: ['name'],
  fields: [{ name: 'name', label: 'Name', required: true }],
};

export function CustomersPage() { return <MasterPage config={customerConfig} />; }
export function MaterialsPage() { return <MasterPage config={materialConfig} />; }
export function ExpenseCategoriesPage() { return <MasterPage config={expenseCategoryConfig} />; }
