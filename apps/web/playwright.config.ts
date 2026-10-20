import {defineConfig,devices} from "@playwright/test";
import path from "path";
import {fileURLToPath} from "url";
const here=path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({
 testDir:path.join(here,"tests/e2e"),fullyParallel:false,workers:1,retries:0,
 timeout:45000,reporter:[["list"],["html",{outputFolder:path.resolve(here,"../../.test-artifacts/playwright-report"),open:"never"}]],
 outputDir:path.resolve(here,"../../.test-artifacts/playwright-results"),
 use:{baseURL:"http://127.0.0.1:13101",trace:"retain-on-failure",permissions:["microphone"]},
 projects:[{name:"chromium",use:{...devices["Desktop Chrome"],launchOptions:{args:["--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream","--mute-audio"]}}}],
 webServer:{command:"node scripts/e2e-server.cjs",cwd:path.resolve(here,"../.."),url:"http://127.0.0.1:13101/health",reuseExistingServer:false,timeout:30000},
});
