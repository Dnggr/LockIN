import { HashRouter } from 'react-router'

// Dark is the default theme. Task 9 replaces this with theme.ts.
document.documentElement.classList.add('dark')

export default function App() {
  return (
    <HashRouter>
      <div>LockIN</div>
    </HashRouter>
  )
}
