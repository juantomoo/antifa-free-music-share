function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDuration(value) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string' && value.includes(':')) return value;
  const totalSeconds = parseInt(value, 10);
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '';
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function clampPercentage(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num)));
}

// Initialize language on load
document.addEventListener('DOMContentLoaded', () => {
  if (typeof initLanguage === 'function') {
    initLanguage();
  }
  
  // Language selector
  document.getElementById('language-select').addEventListener('change', (e) => {
    if (typeof setLanguage === 'function') {
      setLanguage(e.target.value);
      updateDynamicContent();
      
      // Notify main process of language change
      if (window.electronAPI && window.electronAPI.setLanguage) {
        window.electronAPI.setLanguage(e.target.value);
      }
    }
  });

  // Disclaimer link
  const disclaimerLink = document.getElementById('disclaimer-link');
  if (disclaimerLink) {
    disclaimerLink.addEventListener('click', (e) => {
      e.preventDefault();
      if (window.electronAPI && window.electronAPI.openExternal) {
        window.electronAPI.openExternal('disclaimer.html');
      } else {
        // En Web, abrir en la misma ventana
        window.location.href = 'disclaimer.html';
      }
    });
  }
});

// Update dynamic content after language change
function updateDynamicContent() {
  // Update search results if any
  const resultsContainer = document.getElementById('search-results');
  if (resultsContainer.innerHTML.includes('No se encontraron')) {
    resultsContainer.innerHTML = `<p style="color: var(--text-tertiary);">${t('noResults')}</p>`;
  }
}

// Tab switching
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    // Remove active class from all tabs
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    
    // Add active class to clicked tab
    tab.classList.add('active');
    const tabId = tab.getAttribute('data-tab') + '-tab';
    document.getElementById(tabId).classList.add('active');
  });
});

// Select download folder (for downloads)
document.getElementById('select-path-btn').addEventListener('click', async () => {
  try {
    let path;
    if (window.storageManager) {
      path = await window.storageManager.selectFolder();
    } else if (window.electronAPI) {
      path = await window.electronAPI.selectDownloadFolder();
    }
    
    if (path) {
      document.getElementById('download-path').value = path;
      // Ensure directory exists
      if (window.storageManager) {
        await window.storageManager.ensureDirectory(path);
      }
      showNotification('✅ Carpeta seleccionada: ' + path, 'success');
    }
  } catch (error) {
    console.error('Error selecting folder:', error);
    showNotification('❌ Error: ' + error.message, 'error');
  }
});

// Select metadata folder
document.getElementById('select-metadata-btn').addEventListener('click', async () => {
  try {
    let path;
    if (window.storageManager) {
      path = await window.storageManager.selectFolder();
    } else if (window.electronAPI) {
      path = await window.electronAPI.selectFolder();
    }
    
    if (path) {
      document.getElementById('metadata-folder').value = path;
    }
  } catch (error) {
    console.error('Error selecting folder:', error);
    showNotification('❌ Error: ' + error.message, 'error');
  }
});

// Select cover art folder
document.getElementById('select-coverart-btn').addEventListener('click', async () => {
  try {
    let path;
    if (window.storageManager) {
      path = await window.storageManager.selectFolder();
    } else if (window.electronAPI) {
      path = await window.electronAPI.selectFolder();
    }
    
    if (path) {
      document.getElementById('coverart-folder').value = path;
    }
  } catch (error) {
    console.error('Error selecting folder:', error);
    showNotification('❌ Error: ' + error.message, 'error');
  }
});

// Select lyrics folder
document.getElementById('select-lyrics-btn').addEventListener('click', async () => {
  try {
    let path;
    if (window.storageManager) {
      path = await window.storageManager.selectFolder();
    } else if (window.electronAPI) {
      path = await window.electronAPI.selectFolder();
    }
    
    if (path) {
      document.getElementById('lyrics-folder').value = path;
    }
  } catch (error) {
    console.error('Error selecting folder:', error);
    showNotification('❌ Error: ' + error.message, 'error');
  }
});

// Search tracks
document.getElementById('search-btn').addEventListener('click', async () => {
  const query = document.getElementById('search-input').value.trim();
  if (!query) {
    showNotification(t('notifySearchEmpty'), 'warning');
    return;
  }

  const resultsContainer = document.getElementById('search-results');
  resultsContainer.innerHTML = '<div class="loading"></div> <span style="margin-left: 10px;">Buscando...</span>';

  try {
    let tracks = [];
    let searchError = '';
    const isElectronSearch = !!(window.electronAPI && window.electronAPI.searchTracks);
    
    // Prefer Electron main-process search (no CORS, multi-strategy InnerTube + fallbacks)
    if (isElectronSearch) {
      try {
        const result = await window.electronAPI.searchTracks(query);
        if (result && result.success && Array.isArray(result.tracks)) {
          tracks = result.tracks;
        } else if (result && result.error) {
          searchError = result.error;
          console.warn('Electron search failed:', searchError);
        }
      } catch (electronError) {
        searchError = electronError.message;
        console.log('Electron search failed, falling back to client search:', electronError);
      }
    }
    
    // Fallback to client-side search (standalone HTML/Web mode)
    if (tracks.length === 0 && window.youtubeSearchClient) {
      console.log('Using client-side YouTube search');
      tracks = await window.youtubeSearchClient.searchTracks(query);
      if (tracks.length === 0 && !searchError && window.youtubeSearchClient.lastError) {
        searchError = window.youtubeSearchClient.lastCorsError
          ? 'El navegador bloquea las búsquedas directas a YouTube por CORS. Usa la app de escritorio (AppImage / .deb / .rpm / .exe o `npm run electron`).'
          : window.youtubeSearchClient.lastError;
      }
    }
    
    if (tracks.length > 0) {
      displaySearchResults(tracks);
    } else if (searchError) {
      resultsContainer.innerHTML = `<p style="color: var(--accent-red);">${escapeHtml(t('notifyError'))}: ${escapeHtml(searchError)}</p>`;
    } else {
      resultsContainer.innerHTML = `<p style="color: var(--text-tertiary);">${escapeHtml(t('noResults'))}</p>`;
    }
  } catch (error) {
    console.error('Search error:', error);
    resultsContainer.innerHTML = `<p style="color: var(--accent-red);">${escapeHtml(t('notifyError'))}: ${escapeHtml(error.message)}</p>`;
  }
});

// Allow Enter key to trigger search
document.getElementById('search-input').addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    document.getElementById('search-btn').click();
  }
});

// Download playlist
document.getElementById('playlist-btn').addEventListener('click', async () => {
  const url = document.getElementById('playlist-input').value.trim();
  const downloadPath = document.getElementById('download-path').value;

  if (!url) {
    showNotification(t('notifyPlaylistEmpty'), 'warning');
    return;
  }

  if (!downloadPath) {
    showNotification(t('notifyPathEmpty'), 'warning');
    return;
  }

  if (!window.electronAPI || !window.electronAPI.downloadPlaylist) {
    showNotification('⚠️ La descarga de playlists solo está disponible en la app de escritorio.', 'warning');
    return;
  }

  // Show progress section
  const progressSection = document.getElementById('progress-section');
  progressSection.style.display = 'block';
  
  // Disable button during download
  const btn = document.getElementById('playlist-btn');
  btn.disabled = true;
  btn.setAttribute('data-original-text', btn.textContent);
  btn.textContent = t('playlistProcessing');

  try {
    const result = await window.electronAPI.downloadPlaylist(url, downloadPath);
    
    if (result.success) {
      showNotification(result.message || t('notifyCompleted'), 'success');
    } else {
      showNotification(`${t('notifyError')}: ${result.error}`, 'error');
    }
  } catch (error) {
    showNotification(`${t('notifyError')}: ${error.message}`, 'error');
  } finally {
    setTimeout(() => {
      progressSection.style.display = 'none';
    }, 2000);
    btn.disabled = false;
    btn.textContent = btn.getAttribute('data-original-text');
  }
});

// Update metadata
document.getElementById('update-metadata-btn').addEventListener('click', async () => {
  const folderPath = document.getElementById('metadata-folder').value;

  if (!folderPath) {
    showNotification(t('notifyPathEmpty'), 'warning');
    return;
  }

  // Show modal
  showModal('🏷️ Actualizando Metadata');
  
  const btn = document.getElementById('update-metadata-btn');
  btn.disabled = true;
  btn.setAttribute('data-original-text', btn.textContent);
  btn.textContent = t('metadataProcessing');

  try {
    const result = await window.electronAPI.updateMetadata(folderPath);
    
    if (result.success) {
      const failText = result.failed ? ` (${result.failed} sin cambios)` : '';
      showNotification(`✅ Metadata actualizada: ${result.completed} de ${result.total} archivos${failText}`, 'success');
    } else {
      showNotification(`${t('notifyError')}: ${result.error}`, 'error');
    }
  } catch (error) {
    showNotification(`${t('notifyError')}: ${error.message}`, 'error');
  } finally {
    setTimeout(() => {
      hideModal();
    }, 2000);
    btn.disabled = false;
    btn.textContent = btn.getAttribute('data-original-text');
  }
});

// Add cover art
document.getElementById('add-coverart-btn').addEventListener('click', async () => {
  const folderPath = document.getElementById('coverart-folder').value;

  if (!folderPath) {
    showNotification(t('notifyPathEmpty'), 'warning');
    return;
  }

  // Show modal
  showModal('🖼️ Agregando Portadas');
  
  const btn = document.getElementById('add-coverart-btn');
  btn.disabled = true;
  btn.setAttribute('data-original-text', btn.textContent);
  btn.textContent = t('coverProcessing');

  try {
    const result = await window.electronAPI.addCoverArt(folderPath);
    
    if (result.success) {
      const failText = result.failed ? ` (${result.failed} sin portada)` : '';
      showNotification(`✅ Portadas agregadas: ${result.completed} de ${result.total} archivos${failText}`, 'success');
    } else {
      showNotification(`${t('notifyError')}: ${result.error}`, 'error');
    }
  } catch (error) {
    showNotification(`${t('notifyError')}: ${error.message}`, 'error');
  } finally {
    setTimeout(() => {
      hideModal();
    }, 2000);
    btn.disabled = false;
    btn.textContent = btn.getAttribute('data-original-text');
  }
});

// Add lyrics
document.getElementById('add-lyrics-btn').addEventListener('click', async () => {
  const folderPath = document.getElementById('lyrics-folder').value;

  if (!folderPath) {
    showNotification(t('notifyPathEmpty'), 'warning');
    return;
  }

  // Show modal
  showModal('📝 Agregando Letras');
  
  const btn = document.getElementById('add-lyrics-btn');
  btn.disabled = true;
  btn.setAttribute('data-original-text', btn.textContent);
  btn.textContent = t('lyricsProcessing');

  try {
    const result = await window.electronAPI.addLyrics(folderPath);
    
    if (result.success) {
      const failText = result.failed ? ` (${result.failed} sin letras)` : '';
      showNotification(`✅ Letras agregadas: ${result.completed} de ${result.total} archivos${failText}`, 'success');
    } else {
      showNotification(`${t('notifyError')}: ${result.error}`, 'error');
    }
  } catch (error) {
    showNotification(`${t('notifyError')}: ${error.message}`, 'error');
  } finally {
    setTimeout(() => {
      hideModal();
    }, 2000);
    btn.disabled = false;
    btn.textContent = btn.getAttribute('data-original-text');
  }
});

// Display search results
function displaySearchResults(tracks) {
  const resultsContainer = document.getElementById('search-results');
  resultsContainer.innerHTML = '';

  if (tracks.length === 0) {
    resultsContainer.innerHTML = `<p style="color: var(--text-tertiary);">${t('noResults')}</p>`;
    return;
  }

  tracks.forEach((track, index) => {
    const resultItem = document.createElement('div');
    resultItem.className = 'result-item';
    resultItem.setAttribute('data-track-index', index);
    const formattedDuration = formatDuration(track.duration);
    
    resultItem.innerHTML = `
      <div class="result-info">
        <div class="result-title">🎵 ${escapeHtml(track.title)}</div>
        <div class="result-details">
          <span>👤 ${escapeHtml(track.artist)}</span>
          ${track.album && track.album !== 'Unknown Album' ? `<span>💿 ${escapeHtml(track.album)}</span>` : ''}
          ${formattedDuration ? `<span>⏱️ ${escapeHtml(formattedDuration)}</span>` : ''}
        </div>
      </div>
      <button class="btn btn-small download-track-btn" data-track-index="${index}">
        ${escapeHtml(t('downloadTrack'))}
      </button>
    `;
    
    resultsContainer.appendChild(resultItem);
  });

  // Add event listeners to download buttons
  document.querySelectorAll('.download-track-btn').forEach((btn, index) => {
    btn.addEventListener('click', () => downloadSingleTrack(tracks[index]));
  });
}

// Download single track
async function downloadSingleTrack(track) {
  const downloadPath = document.getElementById('download-path').value;
  
  if (!downloadPath) {
    showNotification(t('notifyPathEmpty'), 'warning');
    return;
  }

  // Detectar si estamos en Electron (desktop) con bridge disponible
  const isElectron = !!(window.electronAPI && window.electronAPI.downloadTracks);

  // Verificar que exista al menos una ruta de descarga (Electron bridge o DownloadManager web)
  if (!isElectron && !window.downloadManager) {
    showNotification('⚠️ Download manager no está listo. Recarga la página.', 'warning');
    return;
  }

  showNotification(t('notifyDownloading'), 'info');
  
  const progressSection = document.getElementById('progress-section');
  const progressFill = document.getElementById('progress-fill');
  const progressText = document.getElementById('progress-text');
  const progressMessage = document.getElementById('progress-message');
  
  progressSection.style.display = 'block';
  progressFill.style.width = '0%';
  progressText.textContent = '0%';

  // Extraer videoId de la URL
  let videoId = track.videoId;
  if (!videoId && track.url) {
    const match = track.url.match(/[?&]v=([^&]+)/);
    if (match) videoId = match[1];
  }

  if (!videoId) {
    showNotification('❌ No se pudo obtener el ID del video', 'error');
    progressSection.style.display = 'none';
    return;
  }

  // Ruta preferente en escritorio: usar el bridge de Electron (yt-dlp local), que ya funciona en CLI
  if (isElectron) {
    try {
      // Mapear la pista del UI al formato esperado por el bridge/CLI
      const cliTrack = {
        id: track.videoId || track.id || videoId,
        title: track.title || 'Unknown Title',
        artist: track.artist || 'Unknown Artist',
        album: track.album || 'Unknown Album',
        duration: track.duration || 0,
        url: track.url || `https://www.youtube.com/watch?v=${videoId}`,
        thumbnailUrl: track.thumbnailUrl || track.thumbnail || null,
        source: track.source || 'youtube_music'
      };

      const result = await window.electronAPI.downloadTracks([cliTrack], downloadPath);

      if (result && result.success && result.downloaded > 0) {
        progressFill.style.width = '100%';
        progressText.textContent = '100%';
        progressMessage.textContent = '✅ ¡Descarga completada por yt-dlp local!';
        showNotification(`✅ ${cliTrack.title} descargado exitosamente`, 'success');
      } else {
        const errorMsg = (result && result.error) || 'No se pudo completar la descarga en modo escritorio';
        progressMessage.textContent = `❌ Error: ${errorMsg}`;
        showNotification(`❌ Error: ${errorMsg}`, 'error');
      }
    } catch (error) {
      console.error('Electron download error:', error);
      progressMessage.textContent = `❌ Error: ${error.message}`;
      showNotification(`❌ Error: ${error.message}`, 'error');
    } finally {
      setTimeout(() => {
        progressSection.style.display = 'none';
      }, 3000);
    }

    // Evitar seguir por la ruta web/DownloadManager cuando ya usamos el bridge
    return;
  }

  try {
    const result = await window.downloadManager.downloadTrack(videoId, track, {
      onProgress: (progress) => {
        const percentage = Math.round(progress.progress || 0);
        progressFill.style.width = `${percentage}%`;
        progressText.textContent = `${percentage}%`;
        
        // Mostrar información de progreso
        if (progress.loaded && progress.total) {
          const loadedMB = (progress.loaded / 1024 / 1024).toFixed(2);
          const totalMB = (progress.total / 1024 / 1024).toFixed(2);
          progressMessage.textContent = `Descargando: ${loadedMB} MB / ${totalMB} MB`;
        }
      },
      
      onStatusChange: (status) => {
        const statusMessages = {
          'fetching_info': '🔍 Obteniendo información...',
          'downloading': '⬇️ Descargando audio...',
          'converting': '🔄 Convirtiendo a MP3...',
          'metadata': '🏷️ Agregando metadata...',
          'cover': '🖼️ Descargando cover art...',
          'saving': '💾 Guardando archivo...',
          'completed': '✅ ¡Completado!'
        };
        
        const message = statusMessages[status.status] || status.message;
        progressMessage.textContent = message;
      },
      
      onComplete: (data) => {
        showNotification(`✅ ${track.title} descargado exitosamente`, 'success');
        progressFill.style.width = '100%';
        progressText.textContent = '100%';
        progressMessage.textContent = `✅ Guardado: ${data.filename}`;
      },
      
      onError: (error) => {
        showNotification(`❌ Error: ${error.message}`, 'error');
        progressMessage.textContent = `❌ Error: ${error.message}`;
      }
    });
    
    if (!result.success) {
      showNotification(`❌ ${result.error}`, 'error');
    }
  } catch (error) {
    console.error('Download error:', error);
    showNotification(`❌ Error: ${error.message}`, 'error');
    progressMessage.textContent = `❌ Error: ${error.message}`;
  } finally {
    setTimeout(() => {
      progressSection.style.display = 'none';
    }, 3000);
  }
}


// Progress listeners
if (window.electronAPI && window.electronAPI.onDownloadProgress) {
  window.electronAPI.onDownloadProgress((data) => {
    const progressFill = document.getElementById('progress-fill');
    const progressText = document.getElementById('progress-text');
    const progressMessage = document.getElementById('progress-message');

    if (progressFill && progressText && progressMessage) {
      const pct = clampPercentage(data.percentage);
      progressFill.style.width = `${pct}%`;
      progressText.textContent = `${pct}%`;
      
      if (data.current && data.total) {
        progressMessage.textContent = `${data.message} (${data.current}/${data.total})`;
      } else {
        progressMessage.textContent = data.message;
      }
    }
  });
}

if (window.electronAPI && window.electronAPI.onMetadataProgress) {
  window.electronAPI.onMetadataProgress((data) => {
    const progressFill = document.getElementById('modal-progress-fill');
    const progressText = document.getElementById('modal-progress-text');
    const progressMessage = document.getElementById('modal-message');
    const filesList = document.getElementById('modal-files-list');

    if (progressFill && progressText && progressMessage) {
      const pct = clampPercentage(data.percentage);
      progressFill.style.width = `${pct}%`;
      progressText.textContent = `${pct}%`;
      
      if (data.current && data.total) {
        progressMessage.textContent = `${data.message} (${data.current}/${data.total})`;
      } else {
        progressMessage.textContent = data.message;
      }
      
      // Update files list if provided
      if (data.files && data.files.length > 0 && filesList) {
        filesList.innerHTML = data.files.map(file => {
          const safeStatus = file.status === 'success' ? 'success' : 'error';
          return `<div class="file-item ${safeStatus}">${escapeHtml(file.name)}</div>`;
        }).join('');
      }
    }
  });
}

// Reflexive messages
if (window.electronAPI && window.electronAPI.onReflectiveMessage) {
  window.electronAPI.onReflectiveMessage((message) => {
    const reflexiveElement = document.getElementById('reflexive-message');
    if (reflexiveElement && message) {
      reflexiveElement.innerHTML = `
        <p><strong>${escapeHtml(message.message)}</strong></p>
        <p class="reflexive-context">${escapeHtml(message.context)}</p>
      `;
    }
  });
}

// Toast notification system
function showNotification(message, type = 'info') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = `toast show ${type}`;
  
  setTimeout(() => {
    toast.className = 'toast';
  }, 4000);
}

// Modal functions
function showModal(title) {
  const modal = document.getElementById('progress-modal');
  const modalTitle = document.getElementById('modal-title');
  const progressFill = document.getElementById('modal-progress-fill');
  const progressText = document.getElementById('modal-progress-text');
  const message = document.getElementById('modal-message');
  const filesList = document.getElementById('modal-files-list');
  
  modalTitle.textContent = title || '📊 Procesando...';
  progressFill.style.width = '0%';
  progressText.textContent = '0%';
  message.textContent = 'Iniciando...';
  filesList.innerHTML = '';
  
  modal.classList.add('active');
}

function hideModal() {
  const modal = document.getElementById('progress-modal');
  modal.classList.remove('active');
}

// Hide progress button
document.getElementById('hide-progress-btn').addEventListener('click', () => {
  document.getElementById('progress-section').style.display = 'none';
});
