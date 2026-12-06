import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { useApp } from './context/AppState'
import {
  AccessPage,
  AuthCallbackPage,
  AttentionPage,
  ContentPage,
  InsightsLayout,
  InterventionsPage,
  LoadingView,
  OverviewPage,
  PreferencesPage,
  ResetPage,
  ReportsPage,
  SettingsLayout,
  SettingsPage,
} from './pages'
import './App.css'

export default function App() {
  const { ready, user, bundle } = useApp()
  if (!ready) return <LoadingView />

  const hasWorkspace = Boolean(user && bundle)
  const entry = hasWorkspace ? '/app' : '/login'

  return (
    <Routes>
      <Route path="/" element={<Navigate to={entry} replace />} />
      <Route path="/login" element={hasWorkspace ? <Navigate to="/app" replace /> : <AccessPage mode="login" />} />
      <Route path="/signup" element={hasWorkspace ? <Navigate to="/app" replace /> : <AccessPage mode="signup" />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route path="/reset" element={<ResetPage />} />
      <Route path="/app" element={hasWorkspace ? <AppShell /> : <Navigate to="/login" replace />}>
        <Route index element={<OverviewPage />} />
        <Route path="insights" element={<InsightsLayout />}>
          <Route index element={<Navigate to="attention" replace />} />
          <Route path="attention" element={<AttentionPage />} />
          <Route path="reports" element={<ReportsPage />} />
        </Route>
        <Route path="content" element={<ContentPage />} />
        <Route path="settings" element={<SettingsLayout />}>
          <Route index element={<Navigate to="preferences" replace />} />
          <Route path="preferences" element={<PreferencesPage />} />
          <Route path="interventions" element={<InterventionsPage />} />
          <Route path="account" element={<SettingsPage />} />
        </Route>
        <Route path="analytics" element={<Navigate to="/app/insights/attention" replace />} />
        <Route path="reports" element={<Navigate to="/app/insights/reports" replace />} />
        <Route path="preferences" element={<Navigate to="/app/settings/preferences" replace />} />
        <Route path="interventions" element={<Navigate to="/app/settings/interventions" replace />} />
      </Route>
      <Route path="*" element={<Navigate to={entry} replace />} />
    </Routes>
  )
}
