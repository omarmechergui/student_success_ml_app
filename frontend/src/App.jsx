import { BrowserRouter, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import DashboardPage from "./pages/DashboardPage";
import ModelComparisonPage from "./pages/ModelComparisonPage";
import PredictionPage from "./pages/PredictionPage";
import ModelEvaluationPage from "./pages/ModelEvaluationPage";
import DatasetExplorerPage from "./pages/DatasetExplorerPage";
import FeatureImportancePage from "./pages/FeatureImportancePage";
import LearningCenterPage from "./pages/LearningCenterPage";
import PredictionHistoryPage from "./pages/PredictionHistoryPage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/models" element={<ModelComparisonPage />} />
          <Route path="/predict" element={<PredictionPage />} />
          <Route path="/history" element={<PredictionHistoryPage />} />
          <Route path="/evaluation" element={<ModelEvaluationPage />} />
          <Route path="/dataset" element={<DatasetExplorerPage />} />
          <Route path="/feature-importance" element={<FeatureImportancePage />} />
          <Route path="/learn" element={<LearningCenterPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
