import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";
import DashboardPage from "./pages/DashboardPage";
import ModelComparisonPage from "./pages/ModelComparisonPage";
import PredictionPage from "./pages/PredictionPage";
import ModelEvaluationPage from "./pages/ModelEvaluationPage";
import DatasetExplorerPage from "./pages/DatasetExplorerPage";
import FeatureImportancePage from "./pages/FeatureImportancePage";
import LearningCenterPage from "./pages/LearningCenterPage";
import PredictionHistoryPage from "./pages/PredictionHistoryPage";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import ProfilePage from "./pages/ProfilePage";
import AdminUsersPage from "./pages/AdminUsersPage";
import AdminSystemPage from "./pages/AdminSystemPage";

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            {/* Public / Guest Routes */}
            <Route path="/" element={<DashboardPage />} />
            <Route path="/predict" element={<PredictionPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />

            {/* Authenticated Student & Admin Routes */}
            <Route
              path="/history"
              element={
                <ProtectedRoute>
                  <PredictionHistoryPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/profile"
              element={
                <ProtectedRoute>
                  <ProfilePage />
                </ProtectedRoute>
              }
            />

            {/* Admin-Only Management & Advanced Analytics Routes */}
            <Route
              path="/admin/users"
              element={
                <ProtectedRoute requiredRole="admin">
                  <AdminUsersPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/system"
              element={
                <ProtectedRoute requiredRole="admin">
                  <AdminSystemPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/models"
              element={
                <ProtectedRoute requiredRole="admin">
                  <ModelComparisonPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/evaluation"
              element={
                <ProtectedRoute requiredRole="admin">
                  <ModelEvaluationPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dataset"
              element={
                <ProtectedRoute requiredRole="admin">
                  <DatasetExplorerPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/feature-importance"
              element={
                <ProtectedRoute requiredRole="admin">
                  <FeatureImportancePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/learn"
              element={
                <ProtectedRoute requiredRole="admin">
                  <LearningCenterPage />
                </ProtectedRoute>
              }
            />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
