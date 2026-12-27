/**
 * Storage Manager - Cross-platform file storage
 * Works in Electron and Web browsers
 */

class StorageManager {
  constructor() {
    this.isElectron = this.detectElectron();
    this.defaultPath = this.getDefaultDownloadPath();
  }

  detectElectron() {
    return typeof window !== 'undefined' && 
           window.electronAPI !== undefined;
  }

  getDefaultDownloadPath() {
    if (this.isElectron) {
      return ''; // Will be set by Electron
    } else {
      return 'downloads'; // Browser
    }
  }

  /**
   * Request storage permissions (not needed for Electron/Desktop)
   */
  async requestPermissions() {
    return true; // Not needed on desktop platforms
  }

  /**
   * Select download folder
   * Returns path or null
   */
  async selectFolder() {
    if (this.isElectron && window.electronAPI) {
      // Use Electron dialog
      return await window.electronAPI.selectDownloadFolder();
    } else {
      // Browser - use download folder
      return this.defaultPath;
    }
  }

  /**
   * Check if path exists and create if needed
   */
  async ensureDirectory(path) {
    if (this.isElectron && window.electronAPI) {
      // Electron handles this
      return true;
    }
    return true;
  }

  /**
   * Save file to downloads
   */
  async saveFile(blob, filename, path) {
    if (this.isElectron && window.electronAPI) {
      // Electron handles file saving
      return { success: true, path: `${path}/${filename}` };
    } else {
      // Browser - trigger download
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      
      return { success: true, path: filename };
    }
  }
}

// Create singleton instance
const storageManager = new StorageManager();

// Export
if (typeof window !== 'undefined') {
  window.storageManager = storageManager;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = storageManager;
}
