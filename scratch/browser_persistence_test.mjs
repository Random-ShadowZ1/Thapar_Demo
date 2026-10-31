import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert';

const DIST_DIR = path.resolve('frontend/dist');
const PORT = 4173;
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TEMP_USER_DATA = path.resolve('temp_chrome_profile_' + Date.now());

// 1. Simple static file server for frontend/dist
function startServer() {
  return new Promise((resolve) => {
    const mimeTypes = {
      '.html': 'text/html',
      '.js': 'application/javascript',
      '.css': 'text/css',
      '.svg': 'image/svg+xml',
      '.json': 'application/json',
    };

    const server = http.createServer((req, res) => {
      let reqPath = req.url.split('?')[0];
      let filePath = path.join(DIST_DIR, reqPath === '/' ? 'index.html' : reqPath);

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, 'index.html');
      }

      const ext = path.extname(filePath);
      const contentType = mimeTypes[ext] || 'application/octet-stream';

      try {
        const content = fs.readFileSync(filePath);
        res.writeHead(200, { 'Content-Type': contentType });
        res.end(content);
      } catch (err) {
        res.writeHead(500);
        res.end('Error: ' + err.message);
      }
    });

    server.listen(PORT, '127.0.0.1', () => {
      console.log(`📡 Static test server running on http://127.0.0.1:${PORT}`);
      resolve(server);
    });
  });
}

// 2. Launch Google Chrome headless with remote debugging
function launchChrome() {
  console.log(`🌐 Launching Google Chrome headless from: ${CHROME_PATH}`);
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      '--remote-debugging-port=9222',
      `--user-data-dir=${TEMP_USER_DATA}`,
      '--no-first-run',
      '--no-default-browser-check',
      `http://127.0.0.1:${PORT}`,
    ],
    { stdio: 'ignore' }
  );

  return chromeProcess;
}

// 3. Connect to Chrome CDP via WebSocket
async function connectCDP() {
  let wsUrl = null;
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch('http://127.0.0.1:9222/json');
      const targets = await res.json();
      const pageTarget = targets.find((t) => t.type === 'page');
      if (pageTarget && pageTarget.webSocketDebuggerUrl) {
        wsUrl = pageTarget.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // Chrome starting up
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  if (!wsUrl) {
    throw new Error('Failed to find Chrome page target with webSocketDebuggerUrl');
  }

  console.log(`🔌 Connected to Chrome DevTools Protocol at: ${wsUrl}`);
  const ws = new WebSocket(wsUrl);

  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  let messageId = 1;
  const pendingRequests = new Map();

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pendingRequests.has(msg.id)) {
      const { resolve, reject } = pendingRequests.get(msg.id);
      pendingRequests.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  };

  function sendCommand(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = messageId++;
      pendingRequests.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression) {
    const res = await sendCommand('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error('Evaluation exception: ' + JSON.stringify(res.exceptionDetails));
    }
    return res.result ? res.result.value : undefined;
  }

  async function reloadPage() {
    console.log('🔄 Triggering real browser reload (Page.reload via CDP)...');
    await sendCommand('Page.reload');
    await new Promise((r) => setTimeout(r, 1500));
  }

  return { ws, sendCommand, evaluate, reloadPage };
}

// 4. Main Test Execution
async function run() {
  const server = await startServer();
  const chrome = launchChrome();

  try {
    const cdp = await connectCDP();

    // Enable Runtime and Page domains
    await cdp.sendCommand('Runtime.enable');
    await cdp.sendCommand('Page.enable');

    // Wait for React and Dexie to mount in browser
    console.log('⏳ Waiting for Dexie and React app to initialize in Chrome...');
    await new Promise((r) => setTimeout(r, 2000));

    // Test Step 1: Verify Initial Dexie State & Persistent Device ID
    console.log('\n--- BROWSER TEST STEP 1: INITIAL REPLICA STATE & DEVICE ID ---');
    const step1 = await cdp.evaluate(`(async () => {
      const dbs = await indexedDB.databases();
      const hasDb = dbs.some(d => d.name === 'syncbridge_offline_db_v1');
      const devId = localStorage.getItem('syncbridge_device_id');
      const hasRepo = !!window.__SYNCBRIDGE_REPO__;
      return { hasDb, devId, hasRepo, origin: window.location.origin };
    })()`);
    console.log('Browser initial state:', step1);
    assert.strictEqual(step1.hasDb, true, 'IndexedDB database syncbridge_offline_db_v1 must exist');
    assert.strictEqual(step1.hasRepo, true, 'Repository must be loaded on window');
    assert.ok(step1.devId && step1.devId.startsWith('device-'), 'Stable deviceId must exist');
    const initialDeviceId = step1.devId;

    // Test Step 2: Create a Patient via Repository inside actual Chrome browser
    console.log('\n--- BROWSER TEST STEP 2: CREATE PATIENT IN BROWSER ---');
    const createResult = await cdp.evaluate(`(async () => {
      const { createPatient, getPatientById, getPendingOperations } = window.__SYNCBRIDGE_REPO__;
      
      const patientId = await createPatient({
        clinicId: 'demo-clinic',
        referenceCode: 'CL-BROWSER-01',
        fullName: 'Karan Mehra (browser real test)',
        dateOfBirth: '1990-08-20',
        phone: '000-555-4321',
        village: 'Demo Real Village',
        riskTag: 'urgent',
        medicalNotes: 'Created in real headless Chrome'
      });

      const patient = await getPatientById(patientId);
      const ops = await getPendingOperations();
      const createOp = ops.find(o => o.entityId === patientId && o.kind === 'PATIENT_CREATE');

      return {
        patientId,
        patientName: patient?.fullName,
        patientPhone: patient?.phone,
        operationId: createOp?.operationId,
        kind: createOp?.kind,
        baseRevision: createOp?.baseRevision,
        totalPendingOps: ops.length
      };
    })()`);
    console.log('Created in browser:', createResult);
    assert.ok(createResult.patientId, 'Patient ID must exist');
    assert.ok(createResult.operationId, 'Operation ID must exist');
    assert.strictEqual(createResult.patientName, 'Karan Mehra (browser real test)');
    assert.strictEqual(createResult.kind, 'PATIENT_CREATE');
    assert.strictEqual(createResult.baseRevision, 0);

    const testPatientId = createResult.patientId;
    const initialOpId = createResult.operationId;

    // Test Step 3: REAL BROWSER RELOAD #1 (Verify Persistence across reload)
    console.log('\n--- BROWSER TEST STEP 3: RELOAD BROWSER & CONFIRM PERSISTENCE ---');
    await cdp.reloadPage();

    const afterReload1 = await cdp.evaluate(`(async () => {
      const { getPatientById, getPendingOperations } = window.__SYNCBRIDGE_REPO__;
      const devIdAfter = localStorage.getItem('syncbridge_device_id');
      const patient = await getPatientById('${testPatientId}');
      const ops = await getPendingOperations();
      const createOp = ops.find(o => o.entityId === '${testPatientId}' && o.kind === 'PATIENT_CREATE');

      return {
        patientStillExists: !!patient,
        patientName: patient?.fullName,
        patientPhone: patient?.phone,
        devIdAfter,
        persistedOpId: createOp?.operationId,
        totalPendingOps: ops.length
      };
    })()`);
    console.log('After reload 1:', afterReload1);
    assert.strictEqual(afterReload1.patientStillExists, true, 'Patient must still exist after browser reload');
    assert.strictEqual(afterReload1.patientName, 'Karan Mehra (browser real test)');
    assert.strictEqual(afterReload1.persistedOpId, initialOpId, 'Operation ID must be UNCHANGED across browser reload');
    assert.strictEqual(afterReload1.devIdAfter, initialDeviceId, 'Device ID must remain stable across reload');
    console.log('✅ PASS: Patient and operationId survived browser reload without mutation');

    // Test Step 4: Update Patient in Browser
    console.log('\n--- BROWSER TEST STEP 4: UPDATE PATIENT IN BROWSER ---');
    const updateResult = await cdp.evaluate(`(async () => {
      const { updatePatient, getPatientById, getPendingOperations } = window.__SYNCBRIDGE_REPO__;
      
      await updatePatient('${testPatientId}', {
        phone: '000-777-9999',
        village: 'Demo Updated Village',
        medicalNotes: 'Notes updated in real browser'
      });

      const updated = await getPatientById('${testPatientId}');
      const ops = await getPendingOperations();
      const updateOp = ops.find(o => o.entityId === '${testPatientId}' && o.kind === 'PATIENT_UPDATE');

      return {
        updatedPhone: updated?.phone,
        updatedVillage: updated?.village,
        updateOpId: updateOp?.operationId,
        updateBaseRev: updateOp?.baseRevision,
        totalPendingOps: ops.length
      };
    })()`);
    console.log('Updated in browser:', updateResult);
    assert.strictEqual(updateResult.updatedPhone, '000-777-9999');
    assert.strictEqual(updateResult.updatedVillage, 'Demo Updated Village');
    assert.ok(updateResult.updateOpId, 'Update Operation ID must exist');
    const updateOpId = updateResult.updateOpId;

    // Test Step 5: REAL BROWSER RELOAD #2 (Verify Update Persistence)
    console.log('\n--- BROWSER TEST STEP 5: RELOAD BROWSER #2 & CONFIRM UPDATE PERSISTENCE ---');
    await cdp.reloadPage();

    const afterReload2 = await cdp.evaluate(`(async () => {
      const { getPatientById, getPendingOperations } = window.__SYNCBRIDGE_REPO__;
      const patient = await getPatientById('${testPatientId}');
      const ops = await getPendingOperations();
      const createOp = ops.find(o => o.entityId === '${testPatientId}' && o.kind === 'PATIENT_CREATE');
      const updateOp = ops.find(o => o.entityId === '${testPatientId}' && o.kind === 'PATIENT_UPDATE');

      return {
        persistedPhone: patient?.phone,
        persistedVillage: patient?.village,
        createOpIdStillSame: createOp?.operationId === '${initialOpId}',
        updateOpIdStillSame: updateOp?.operationId === '${updateOpId}',
        totalPendingOps: ops.length
      };
    })()`);
    console.log('After reload 2:', afterReload2);
    assert.strictEqual(afterReload2.persistedPhone, '000-777-9999', 'Updated phone must persist across reload');
    assert.strictEqual(afterReload2.persistedVillage, 'Demo Updated Village', 'Updated village must persist across reload');
    assert.strictEqual(afterReload2.createOpIdStillSame, true, 'Initial PATIENT_CREATE operation ID must remain identical');
    assert.strictEqual(afterReload2.updateOpIdStillSame, true, 'PATIENT_UPDATE operation ID must remain identical');
    console.log('✅ PASS: Patient update and both operation IDs survived second browser reload');

    // Test Step 6: Soft Deletion in Browser
    console.log('\n--- BROWSER TEST STEP 6: SOFT DELETE IN BROWSER ---');
    const deleteResult = await cdp.evaluate(`(async () => {
      const { deletePatient, getPatientById, getAllPatients, getPendingOperations } = window.__SYNCBRIDGE_REPO__;
      
      await deletePatient('${testPatientId}');
      const patient = await getPatientById('${testPatientId}');
      const activePatients = await getAllPatients();
      const ops = await getPendingOperations();
      const deleteOp = ops.find(o => o.entityId === '${testPatientId}' && o.kind === 'PATIENT_DELETE');

      return {
        isTombstoned: patient?.deletedAt !== null,
        hiddenFromActive: !activePatients.some(p => p.patientId === '${testPatientId}'),
        deleteOpId: deleteOp?.operationId,
        totalPendingOps: ops.length
      };
    })()`);
    console.log('Soft delete result:', deleteResult);
    assert.strictEqual(deleteResult.isTombstoned, true, 'deletedAt must be set on patient record');
    assert.strictEqual(deleteResult.hiddenFromActive, true, 'Soft-deleted patient must be excluded from active registry');
    assert.ok(deleteResult.deleteOpId, 'PATIENT_DELETE operation must exist in outbox');
    console.log('✅ PASS: Soft deletion and tombstoning verified in browser');

    console.log('\n🎉 ALL REAL BROWSER TESTS IN HEADLESS GOOGLE CHROME PASSED WITH 100% PERSISTENCE!\n');
    cdp.ws.close();
  } finally {
    chrome.kill();
    server.close();
    try {
      fs.rmSync(TEMP_USER_DATA, { recursive: true, force: true });
    } catch {}
  }
}

run().catch((err) => {
  console.error('❌ Browser test failed:', err);
  process.exit(1);
});
