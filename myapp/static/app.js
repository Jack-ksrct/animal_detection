var dropZone     = document.getElementById('dropZone');
var fileInput    = document.getElementById('fileInput');
var previewBox   = document.getElementById('previewBox');
var previewMedia = document.getElementById('previewMedia');
var fileMeta     = document.getElementById('fileMeta');
var clearBtn     = document.getElementById('clearBtn');
var detectBtn    = document.getElementById('detectBtn');

var reportIdle    = document.getElementById('reportIdle');
var reportLoading = document.getElementById('reportLoading');
var reportBox     = document.getElementById('reportBox');

var currentFile = null;

dropZone.addEventListener('dragover', function(e) {
    e.preventDefault();
    dropZone.classList.add('over');
});

dropZone.addEventListener('dragleave', function() {
    dropZone.classList.remove('over');
});

dropZone.addEventListener('drop', function(e) {
    e.preventDefault();
    dropZone.classList.remove('over');
    var droppedFile = e.dataTransfer.files[0];
    if (droppedFile) handleFile(droppedFile);
});

dropZone.addEventListener('click', function(e) {
    if (!e.target.classList.contains('btn-browse')) {
        fileInput.click();
    }
});

fileInput.addEventListener('change', function() {
    if (fileInput.files[0]) handleFile(fileInput.files[0]);
});

function handleFile(file) {
    var allowedTypes = [
        'image/jpeg', 'image/png', 'image/gif', 'image/webp',
        'video/mp4', 'video/quicktime', 'video/webm'
    ];

    if (!allowedTypes.includes(file.type)) {
        alert('Unsupported file type.\nPlease upload an image (JPG, PNG) or video (MP4, MOV, WEBM).');
        return;
    }

    if (file.size > 50 * 1024 * 1024) {
        alert('File too large. Maximum allowed size is 50 MB.');
        return;
    }

    currentFile = file;
    showPreview(file);
    detectBtn.disabled = false;
    showState('idle');
}

function showPreview(file) {
    previewMedia.innerHTML = '';
    var tempURL = URL.createObjectURL(file);

    if (file.type.startsWith('image/')) {
        var img = document.createElement('img');
        img.src = tempURL;
        img.alt = 'Selected image';
        previewMedia.appendChild(img);
    } else {
        var video = document.createElement('video');
        video.src = tempURL;
        video.controls = true;
        video.muted = true;
        previewMedia.appendChild(video);
    }

    fileMeta.textContent = file.name + '  \u00b7  ' + formatFileSize(file.size);
    previewBox.style.display = 'block';
}

clearBtn.addEventListener('click', function() {
    currentFile = null;
    fileInput.value = '';
    previewBox.style.display = 'none';
    previewMedia.innerHTML = '';
    fileMeta.textContent = '';
    detectBtn.disabled = true;
    showState('idle');
});

detectBtn.addEventListener('click', async function() {
    if (!currentFile) return;

    detectBtn.disabled = true;
    showState('loading');

    try {
        var result = await detectAnimals(currentFile);
        buildReport(result, currentFile);
        showState('report');
    } catch (err) {
        alert('Detection error: ' + err.message);
        showState('idle');
    } finally {
        detectBtn.disabled = false;
    }
});

function showState(state) {
    reportIdle.style.display    = (state === 'idle')    ? 'flex' : 'none';
    reportLoading.style.display = (state === 'loading') ? 'flex' : 'none';
    reportBox.style.display     = (state === 'report')  ? 'flex' : 'none';
    if (state === 'report') reportBox.style.flexDirection = 'column';
}

// Real API call — no stub — sends file to Django /detect/ endpoint
async function detectAnimals(file) {
    var formData = new FormData();
    formData.append('file', file);

    var response = await fetch('/detect/', {
        method: 'POST',
        body: formData
        // Do NOT set Content-Type manually — browser sets it with boundary automatically
    });

    if (!response.ok) {
        throw new Error('Server error: ' + response.status);
    }

    return await response.json();
}

function buildReport(data, file) {

    var now = new Date();
    var timestamp = now.toLocaleDateString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
    });

    // Report header
    document.getElementById('reportTimestamp').textContent = timestamp;
    document.getElementById('reportStatus').textContent    = '\u2714 Complete';

    // File details
    document.getElementById('rFileName').textContent  = file.name;
    document.getElementById('rFileType').textContent  = file.type;
    document.getElementById('rFileSize').textContent  = formatFileSize(file.size);
    document.getElementById('rMediaKind').textContent = file.type.startsWith('image/') ? 'Image \ud83d\uddbc' : 'Video \ud83c\udfa5';

    var animals = data.animals || [];

    // Total = sum of counts across all species
    var totalCount = 0;
    for (var i = 0; i < animals.length; i++) {
        totalCount += (animals[i].count || 1);
    }

    // Average confidence across all species
    var avgConfText = '\u2014';
    if (animals.length > 0) {
        var sum = 0;
        for (var j = 0; j < animals.length; j++) sum += animals[j].confidence;
        avgConfText = Math.round((sum / animals.length) * 100) + '%';
    }

    document.getElementById('sumTotal').textContent   = totalCount;
    document.getElementById('sumSpecies').textContent = animals.length;
    document.getElementById('sumConf').textContent    = avgConfText;

    document.getElementById('footerId').textContent = 'ID: AS-' + now.getTime().toString(36).toUpperCase();

    // Detection table
    var tbody = document.getElementById('detectionTableBody');
    tbody.innerHTML = '';

    if (animals.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:20px;">No animals found.</td></tr>';
    } else {
        animals.forEach(function(animal, index) {
            var pct = Math.round(animal.confidence * 100);

            var barClass    = 'cf-green';
            var ratingClass = 'rat-high';
            var ratingLabel = 'High';

            if (pct < 80 && pct >= 55) {
                barClass = 'cf-gold'; ratingClass = 'rat-mid'; ratingLabel = 'Medium';
            } else if (pct < 55) {
                barClass = 'cf-rose'; ratingClass = 'rat-low'; ratingLabel = 'Low';
            }

            var row = document.createElement('tr');
            row.innerHTML = `
                <td style="font-family:'Space Mono',monospace;color:var(--text-muted);font-weight:600">${String(index + 1).padStart(2, '0')}</td>
                <td>
                    <div class="a-name">
                        <div class="a-emoji">${animal.emoji || '\ud83d\udc3e'}</div>
                        <span>${animal.name}</span>
                    </div>
                </td>
                <td>
                    <div class="cbar-wrap">
                        <div class="cbar-track">
                            <div class="cbar-fill ${barClass}" style="width:${pct}%"></div>
                        </div>
                        <span class="cbar-pct">${pct}%</span>
                    </div>
                </td>
                <td style="font-family:'Space Mono',monospace;font-weight:700">${animal.count || 1}</td>
                <td><span class="rat-badge ${ratingClass}">${ratingLabel}</span></td>
            `;
            tbody.appendChild(row);
        });
    }

    document.getElementById('remarksText').textContent = data.remarks || 'No remarks provided.';

    // Detection snapshot with bounding boxes
    var snapshotSection = document.getElementById('snapshotSection');
    if (snapshotSection) {
        if (data.snapshot) {
            snapshotSection.style.display = 'block';
            document.getElementById('snapshotImg').src = 'data:image/jpeg;base64,' + data.snapshot;
        } else {
            snapshotSection.style.display = 'none';
        }
    }
}

function formatFileSize(bytes) {
    if (bytes < 1024)         return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}