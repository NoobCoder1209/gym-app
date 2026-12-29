import { Route, Routes } from 'react-router'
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
          <Route path="/" element={<Placeholder title="Today" />} />
          <Route path="/calendar" element={<Placeholder title="Calendar" />} />
          <Route path="/scan" element={<Placeholder title="Scan" />} />
          <Route path="/plan" element={<Placeholder title="Plan" />} />
          <Route path="/settings" element={<Placeholder title="Settings" />} />
          <Route path="*" element={<Placeholder title="Not found" />} />
        </Routes>
      </main>
      <TabBar />
    </div>
  )
}
