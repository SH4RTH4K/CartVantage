import { defineConfig } from 'vite';
import { fileURLToPath } from 'url';
import { dirname, resolve, join } from 'path';
import { readdirSync, readFileSync, writeFileSync } from 'fs';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'zlib';
import laravel from 'laravel-vite-plugin';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function precompressAssets() {
    return {
        name: 'precompress-assets',
        apply: 'build',
        closeBundle() {
            const assetsDir = resolve(__dirname, 'public/build/assets');
            let entries = [];
            try {
                entries = readdirSync(assetsDir, { withFileTypes: true });
            } catch {
                return;
            }
            for (const entry of entries) {
                if (!entry.isFile() || !/\.(js|css|svg|json)$/i.test(entry.name)) {
                    continue;
                }
                const fullPath = join(assetsDir, entry.name);
                const raw = readFileSync(fullPath);
                if (raw.length < 512) {
                    continue;
                }
                writeFileSync(`${fullPath}.gz`, gzipSync(raw, { level: 9 }));
                writeFileSync(`${fullPath}.br`, brotliCompressSync(raw, {
                    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
                }));
            }
        },
    };
}

export default defineConfig({
    plugins: [
        laravel({
            input: ['resources/js/app.jsx', 'resources/css/app.css', 'resources/css/storefront.css', 'resources/css/landing.css'],
            refresh: true,
        }),
        react(),
        tailwindcss(),
        precompressAssets(),
    ],
    resolve: {
        alias: {
            '@': resolve(__dirname, 'resources/js'),
        },
        dedupe: ['react', 'react-dom', '@inertiajs/react'],
    },
    build: {
        rollupOptions: {
            output: {
                manualChunks(id) {
                    if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/@inertiajs/')) {
                        return 'vendor-react';
                    }
                },
            },
        },
    },
    server: {
        watch: {
            ignored: ['**/storage/framework/views/**'],
        },
    },
});

