import { Route, Routes } from 'react-router'
import { CalendarPage } from '../features/calendar/CalendarPage'
import { DayPage } from '../features/calendar/DayPage'
import { DayTypePage } from '../features/daytypes/DayTypePage'
import { MealEditPage, MealListPage } from '../features/meals/MealList'
import { FoodEditPage, FoodListPage } from '../features/foods/FoodList'
import { PlanPage } from '../features/plan/PlanPage'
import { ScanPage } from '../features/scan/ScanPage'
import { SettingsPage } from '../features/settings/SettingsPage'
import { SchedulePage } from '../features/training/SchedulePage'
import { SessionEditPage, SessionListPage } from '../features/training/SessionList'
import { TrainingPage } from '../features/training/TrainingPage'
import { TodayPage } from '../features/today/TodayPage'
import { TabBar } from './TabBar'

function Placeholder({ title }: { title: string }) {
  return (
    <section className="px-4 pt-4">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
    </section>
  )
}

/** App shell. Contains no router: main.tsx provides HashRouter, tests provide MemoryRouter. */
export function App() {
  return (
    <div className="min-h-dvh bg-bg text-text">
      <main
        className="mx-auto max-w-lg"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: 'calc(5rem + env(safe-area-inset-bottom))',
        }}
      >
        <Routes>
          <Route path="/" element={<TodayPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/calendar/:date" element={<DayPage />} />
          <Route path="/scan" element={<ScanPage />} />
          <Route path="/plan" element={<PlanPage />} />
          <Route path="/plan/days/:id" element={<DayTypePage />} />
          <Route path="/plan/meals" element={<MealListPage />} />
          <Route path="/plan/meals/new" element={<MealEditPage />} />
          <Route path="/plan/meals/:id" element={<MealEditPage />} />
          <Route path="/plan/foods" element={<FoodListPage />} />
          <Route path="/plan/foods/new" element={<FoodEditPage />} />
          <Route path="/plan/foods/:id" element={<FoodEditPage />} />
          <Route path="/plan/schedule" element={<SchedulePage />} />
          <Route path="/plan/sessions" element={<SessionListPage />} />
          <Route path="/plan/sessions/new" element={<SessionEditPage />} />
          <Route path="/plan/sessions/:id" element={<SessionEditPage />} />
          <Route path="/today/training" element={<TrainingPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Placeholder title="Not found" />} />
        </Routes>
      </main>
      <TabBar />
    </div>
  )
}
