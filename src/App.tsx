import { lazy, useEffect, useState } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router';
import { Layout } from './app/Layout';
import { ConfirmHost, ToastHost } from './ui/kit';
import { ensureInitialData } from './db/repo';
import { UpdatePrompt } from './app/UpdatePrompt';

const Dashboard = lazy(() => import('./modules/Dashboard'));
const Roadmap = lazy(() => import('./modules/Roadmap'));
const Script = lazy(() => import('./modules/script/ScriptModule'));
const Dramaturgy = lazy(() => import('./modules/Dramaturgy'));
const Characters = lazy(() => import('./modules/Characters'));
const Concept = lazy(() => import('./modules/Concept'));
const Blocking = lazy(() => import('./modules/blocking/BlockingModule'));
const Scenography = lazy(() => import('./modules/Scenography'));
const Rehearsals = lazy(() => import('./modules/Rehearsals'));
const Cues = lazy(() => import('./modules/Cues'));
const Journal = lazy(() => import('./modules/Journal'));
const Diploma = lazy(() => import('./modules/Diploma'));
const Materials = lazy(() => import('./modules/Materials'));
const Settings = lazy(() => import('./modules/settings/Settings'));

export default function App() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    ensureInitialData()
      .then(() => setReady(true))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  if (error) {
    return (
      <div className="mx-auto mt-24 max-w-lg p-6 text-center">
        <h1 className="font-display text-2xl">Не вдалося відкрити локальне сховище</h1>
        <p className="mt-2 text-text-2">
          Браузер не дозволив доступ до IndexedDB (можливо, приватний режим або заборона сховища). Деталі: {error}
        </p>
      </div>
    );
  }
  if (!ready) return <div className="p-8 text-text-3">Відкриваю робочий простір…</div>;
  return (
    // HashRouter: GitHub Pages has no server-side rewrites, so hash routes are the reliable choice.
    <HashRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/roadmap" element={<Roadmap />} />
          <Route path="/script" element={<Script />} />
          <Route path="/dramaturgy" element={<Dramaturgy />} />
          <Route path="/characters" element={<Characters />} />
          <Route path="/concept" element={<Concept />} />
          <Route path="/blocking" element={<Blocking />} />
          <Route path="/scenography" element={<Scenography />} />
          <Route path="/rehearsals" element={<Rehearsals />} />
          <Route path="/cues" element={<Cues />} />
          <Route path="/journal" element={<Journal />} />
          <Route path="/diploma" element={<Diploma />} />
          <Route path="/materials" element={<Materials />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </Layout>
      <ConfirmHost />
      <ToastHost />
      <UpdatePrompt />
    </HashRouter>
  );
}
