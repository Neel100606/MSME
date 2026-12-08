import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { BusinessProvider } from './context/BusinessContext';
import AppLayout, { RequireAuth } from './components/AppLayout';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import BusinessesPage from './pages/BusinessesPage';
import BusinessHome from './pages/BusinessHome';
import { CustomersPage, MaterialsPage, ExpenseCategoriesPage } from './pages/ledger/MastersPage';
import SuppliersPage from './pages/ledger/SuppliersPage';
import DocumentPage, { invoiceKind, billKind } from './pages/ledger/DocumentPage';
import PaymentPage, { receiptKind, supplierPaymentKind } from './pages/ledger/PaymentPage';
import ExpensesPage from './pages/ledger/ExpensesPage';
import AgingPage from './pages/ledger/AgingPage';
import DocumentsPage from './pages/ledger/DocumentsPage';
import ReportsPage from './pages/reports/ReportsPage';
import InsightsPage from './pages/insights/InsightsPage';
import CopilotPage from './pages/copilot/CopilotPage';

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <BusinessProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route element={<RequireAuth />}>
              <Route element={<AppLayout />}>
                <Route path="/businesses" element={<BusinessesPage />} />
                <Route path="/b/:businessId" element={<BusinessHome />} />
                <Route path="/b/:businessId/customers" element={<CustomersPage />} />
                <Route path="/b/:businessId/suppliers" element={<SuppliersPage />} />
                <Route path="/b/:businessId/materials" element={<MaterialsPage />} />
                <Route path="/b/:businessId/masters" element={<ExpenseCategoriesPage />} />
                <Route path="/b/:businessId/invoices" element={<DocumentPage kind={invoiceKind} />} />
                <Route path="/b/:businessId/bills" element={<DocumentPage kind={billKind} />} />
                <Route path="/b/:businessId/receipts" element={<PaymentPage kind={receiptKind} />} />
                <Route path="/b/:businessId/supplier-payments" element={<PaymentPage kind={supplierPaymentKind} />} />
                <Route path="/b/:businessId/expenses" element={<ExpensesPage />} />
                <Route path="/b/:businessId/aging" element={<AgingPage />} />
                <Route path="/b/:businessId/documents" element={<DocumentsPage />} />
                <Route path="/b/:businessId/reports" element={<ReportsPage />} />
                <Route path="/b/:businessId/insights" element={<InsightsPage />} />
                <Route path="/b/:businessId/copilot" element={<CopilotPage />} />
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/businesses" replace />} />
          </Routes>
        </BusinessProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
