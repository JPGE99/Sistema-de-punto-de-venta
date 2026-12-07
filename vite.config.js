// Configura la compilación del cliente y el procesamiento de Tailwind CSS.

import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({ plugins: [tailwindcss()] });
