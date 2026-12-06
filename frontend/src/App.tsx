import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import AppLayout from "./AppLayout";
import InstructionPage from "./pages/InstructionPage";
import ChatPage from "./pages/ChatPage";
import ExperimentInfoPage from "./pages/ExperimentInfoPage";
import AdminPage from "./pages/AdminPage";

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/admin" element={<AdminPage />} />
        <Route element={<AppLayout />}>
          <Route path="/instruction" element={<InstructionPage />} />
          <Route path="/experiment-info" element={<ExperimentInfoPage />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="*" element={<Navigate to="/instruction" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
