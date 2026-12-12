const $ = id => document.getElementById(id);
const player = $('player');
const timeline = $('timeline');
const choices = [...document.querySelectorAll('[name=visibility]')];
let state, token, info, editing, review, poll, stopTimer;
let loading = false;
let generation = 0;
let replayEnd = null;

function time(frame) {
    const pad = n => String(n).padStart(2,'0');
    return pad(Math.floor(frame / 3000)) + ':' + pad(Math.floor(frame / 50) % 60)
        + '.' + pad(frame % 50 * 2);
}

function notice(text, error = false) {
    $('notice').textContent = text;
    $('notice').classList.toggle('error',error);
}

async function request(path, data) {
    const response = await fetch(path,data ? {
        method:'POST',
        headers:{ 'Content-Type':'application/json', 'X-Selector-Token':token },
        body:JSON.stringify({ ...data,revision:state.revision }),
    } : {});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
}

function stopReplay() {
    clearTimeout(stopTimer);
    replayEnd = null;
}

function monitor() {
    if (replayEnd === null || player.paused) return;
    const remaining = (replayEnd - player.currentTime) / player.playbackRate;
    if (remaining <= 0.002) {
        const end = replayEnd;
        player.pause();
        stopReplay();
        // Leave the final included frame visible.
        player.currentTime = end - 0.01;
        return;
    }
    stopTimer = setTimeout(monitor, Math.min(100, Math.max(1,remaining * 1000 - 3)));
}

player.addEventListener('pause',stopReplay);
player.addEventListener('ended',stopReplay);
player.addEventListener('error',() => notice('This recording cannot play in this browser.',true));

function updateFrame(value, seek = true) {
    stopReplay();
    player.pause();
    const frame = Math.max(0,Math.min(Number(timeline.max),value));
    timeline.value = frame;
    $('times').textContent = time(frame) + ' – ' + time(frame + 350);
    $('frame').textContent = 'Frame ' + frame;
    timeline.setAttribute('aria-valuetext','Start ' + time(frame) + ', frame ' + frame);
    $('window').style.left = (frame * 2000 / info.durationMs) + '%';
    $('window').style.width = (700000 / info.durationMs) + '%';
    $('back').disabled = !frame;
    $('next').disabled = frame === Number(timeline.max);
    if (seek) player.currentTime = (frame + 0.5) / 50;
}

timeline.oninput = () => updateFrame(Number(timeline.value));
$('back').onclick = () => updateFrame(Number(timeline.value) - 1);
$('next').onclick = () => updateFrame(Number(timeline.value) + 1);
$('mark').onclick = () => updateFrame(Math.floor(player.currentTime * 50 + 0.00001));
$('replay').onclick = async () => {
    stopReplay();
    const start = Number(timeline.value) / 50;
    player.currentTime = start;
    replayEnd = start + 7;
    try {
        await player.play();
        monitor();
    } catch (error) {
        if (error.name !== 'AbortError') notice('Playback failed. Check browser audio and video support.',true);
    }
};

function resetEdit() {
    editing = undefined;
    $('cancel').hidden = true;
    $('save').textContent = '+ Add to queue';
    choices.forEach(input => { input.checked = false; });
    $('save').disabled = true;
}

async function select(file, item) {
    const current = ++generation;
    resetEdit();
    info = undefined;
    render();
    $('editor').disabled = true;
    stopReplay();
    player.pause();
    $('camera').textContent = 'Checking recording…';
    $('duration').textContent = $('times').textContent = $('frame').textContent = '';
    $('source').value = file;
    player.src = '/media/' + file;
    try {
        const result = await request('/info/' + file);
        if (current !== generation) return;
        info = result;
        timeline.max = info.durationMs / 20 - 350;
        $('camera').textContent = [info.camera,info.recordedAt,info.timezone].filter(Boolean).join(' · ') || 'Capture details unknown';
        $('duration').textContent = time(info.durationMs / 20) + ' · 50 fps';
        if (item) {
            editing = item.id;
            $('cancel').hidden = false;
            $('save').textContent = 'Save changes';
            choices.forEach(input => { input.checked = input.value === item.visibility; });
            $('save').disabled = false;
        }
        updateFrame(item?.startFrame ?? 0,Boolean(item));
        render();
        $('editor').disabled = loading || state.busy;
    } catch (error) {
        if (current === generation) $('camera').textContent = error.message;
    }
}

function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
}

const pending = item => !['draft','skipped'].includes(item.status) && !(state.allowLocal && item.status === 'imported');
function row(item, editable) {
    const li = document.createElement('li');
    li.append(element('strong',item.name),element('time',time(item.startFrame) + ' – ' + time(item.startFrame+350)),
        element('p',item.camera || 'Camera unknown'),element('p',item.capture?.replace('T',' ') || 'Capture time unknown'));
    const actions = document.createElement('div');
    actions.className = 'row';
    const status = state.active === item.id ? 'processing…' : item.status;
    actions.append(element('small',item.visibility + (editable ? ' · ' + status : '')));
    if (editable) {
        if (pending(item)) {
            const edit = element('button','Edit');
            edit.disabled = loading || state.busy;
            edit.onclick = () => {
                select(item.file,item);
                $('source').scrollIntoView({block:'nearest'});
            };
            actions.append(edit);
        }
        const remove = element('button','Remove');
        remove.disabled = loading || state.busy;
        remove.onclick = async () => {
            if (await change({action:'remove',id:item.id}) && editing === item.id) {
                resetEdit();
                render();
            }
        };
        actions.append(remove);
    }
    li.append(actions);
    return li;
}

function render() {
    const disabled = loading || state.busy;
    $('editor').disabled = disabled || !info;
    $('source').disabled = disabled;
    $('count').textContent = state.items.length;
    $('list').replaceChildren(...state.items.map(item => row(item,true)));
    $('empty').hidden = Boolean(state.items.length);
    $('review').disabled = disabled || !state.items.some(pending) || Boolean(editing);
    $('review').textContent = state.busy ? 'Processing…' : 'Review selections →';
    clearTimeout(poll);
    if (state.busy) poll = setTimeout(refresh,700);
}

async function refresh() {
    try {
        state = await request('/state');
        token = state.token;
        notice(state.message);
        render();
    } catch {
        notice('Selector disconnected. Check the terminal and reopen the local URL.',true);
    }
}

async function change(data) {
    loading = true;
    render();
    notice(data.action === 'review' ? 'Verifying source checksums…' : '');
    try {
        state = await request('/queue',data);
        notice(state.message);
        return true;
    } catch (error) {
        await refresh();
        notice(error.message,true);
        return false;
    } finally {
        loading = false;
        render();
    }
}

$('source').onchange = () => select($('source').value);
choices.forEach(input => { input.onchange = () => { $('save').disabled = false; }; });
$('cancel').onclick = () => { resetEdit(); render(); };
$('save').onclick = async () => {
    if (await change({ action:'save', id:editing, file:$('source').value, stamp:info.stamp,
        startFrame:Number(timeline.value), visibility:choices.find(input => input.checked)?.value })) {
        resetEdit();
        render();
        $('list').scrollTop = $('list').scrollHeight;
    }
};
$('review').onclick = async () => {
    player.pause();
    if (!await change({action:'review'})) return;
    review = state.review;
    const items = state.items.filter(pending);
    const publicCount = items.filter(item => item.visibility === 'public').length;
    $('totals').textContent = items.length + ' × 7 seconds · ' + publicCount + ' public · '
        + (items.length - publicCount) + ' private';
    $('plan').replaceChildren(...items.map(item => row(item,false)));
    $('import').hidden = !state.allowLocal;
    $('push').hidden = !state.allowPush;
    $('summary').showModal();
};
$('close').onclick = () => $('summary').close();
$('process').onclick = () => {
    $('summary').close();
    change({action:'process',review});
};
$('import').onclick = () => {
    if (!confirm('Import drafts into local development storage only? Nothing will be published.')) return;
    $('summary').close();
    change({action:'import',review});
};
$('push').onclick = () => {
    if (!confirm('Upload these excerpts to the configured clip buckets and create drafts?')) return;
    $('summary').close();
    change({action:'push',review});
};

await refresh();
if (state) {
    $('mode').textContent = state.allowPush ? 'Upload enabled' : 'Local only';
    for (const file of state.files) $('source').add(new Option(file.name,file.id));
    select(state.files[0].id);
}
