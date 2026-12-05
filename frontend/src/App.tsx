import { useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { IncidentDetailPage } from './pages/IncidentDetailPage';
import { IncidentsPage } from './pages/IncidentsPage';

export function App() {
  const [announcement, setAnnouncement] = useState('');

  return (
    <Layout announcement={announcement}>
      <Routes>
        <Route path="/" element={<DashboardPage onAnnounce={setAnnouncement} />} />
        <Route path="/incidents" element={<IncidentsPage />} />
        <Route
          path="/incidents/:id"
          element={<IncidentDetailPage onAnnounce={setAnnouncement} />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export default App;
