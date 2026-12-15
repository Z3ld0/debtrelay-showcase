import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans'
import './app.css'
import { App } from './App'
import { restore } from './update'

const root = createRoot(document.getElementById('root')!)
void restore().then(session => root.render(<App restored={session} />))
