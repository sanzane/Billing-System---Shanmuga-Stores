import { app, BrowserWindow, shell, Menu } from 'electron'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { closeDatabase, openDatabase } from './db/database'
import { dataPaths } from './paths'
import { registerIpc } from './ipc/register'
import { initBackups, runAutoBackupIfDue } from './services/backup'
import { initPrinter } from './services/printer'
import { getSettings } from './services/settings'

app.setName('Sri Shanmuga Stores')
// Keep a stable userData folder name regardless of productName/dev mode.
// Data lives on D: when it exists (override with SHANMUGA_DATA_DIR); otherwise the normal AppData folder.
const dataDir =
  process.env['SHANMUGA_DATA_DIR'] ||
  (process.platform === 'win32' && existsSync('D:\\') ? 'D:\\SriShanmugaData' : join(app.getPath('appData'), 'sri-shanmuga-stores'))
app.setPath('userData', dataDir)

if (!app.requestSingleInstanceLock()) app.quit()

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280, height: 800, minWidth: 1000, minHeight: 640, show: false,
    title: 'Sri Shanmuga Stores', backgroundColor: '#ffffff',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true
    }
  })
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (e, url) => {
    const dev = process.env['ELECTRON_RENDERER_URL']
    if (!(dev && url.startsWith(dev))) { e.preventDefault(); if (/^https?:/.test(url)) void shell.openExternal(url) }
  })
  if (process.env['ELECTRON_RENDERER_URL']) void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(async () => {
  const paths = dataPaths()
  openDatabase(paths.db)
  initBackups(paths.backups)
  initPrinter(paths.invoices)
  registerIpc()
  Menu.setApplicationMenu(null)
  createWindow()
  try {
    const s = getSettings()
    await runAutoBackupIfDue(s.auto_backup_enabled === '1', Number(s.auto_backup_keep) || 14)
  } catch (e) { console.error('Auto-backup failed:', e) }
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus() } })
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('before-quit', () => closeDatabase())
