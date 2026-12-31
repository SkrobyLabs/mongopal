import * as App from '../bindings/github.com/peternagy/mongopal/app'

// Some components read the service at module evaluation time. Install it
// synchronously before importing the React tree, including on a Vite reload.
window.go = { main: { App } }
