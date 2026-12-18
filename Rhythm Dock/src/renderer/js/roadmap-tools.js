'use strict';
// Later roadmap UI uses explicit preload operations and the existing transport.
window.RhythmRoadmap = {install};
function install(actions) {
    const api=window.api,engine=actions.engine;
    const call=async(name,value)=>{const r=await api.roadmap(name,value);if(!r.ok)throw new Error(r.error);return r.data;};
    const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
    const button=(text,fn,parent)=>{const b=el('button',text);b.type='button';b.addEventListener('click',async()=>{
        try{await fn();}catch(error){status.textContent=error.message;}});if(parent)parent.append(b);return b;};
    const field=(label,type='text',value='',parent=body)=>{const l=el('label',null,'rd-field');l.append(el('span',label));
        const input=el(type==='textarea'?'textarea':'input');if(type!=='textarea')input.type=type;input.value=value;l.append(input);parent.append(l);return input;};
    const select=(label,choices,parent=body)=>{const l=el('label',null,'rd-field');l.append(el('span',label));const s=el('select');
        for(const [value,text] of choices){const o=el('option',text);o.value=value;s.append(o);}l.append(s);parent.append(l);return s;};
    const row=(parent=body)=>{const r=el('div',null,'rd-row');parent.append(r);return r;};
    const dialog=el('dialog',null,'rd-dialog');dialog.id='roadmap-dialog';dialog.setAttribute('aria-labelledby','rd-heading');
    const head=el('div',null,'rd-head');
    const heading=el('h2','Tools');heading.id='rd-heading';heading.tabIndex=-1;
    head.append(heading);
    const closeButton=button('Close',()=>dialog.close(),head);
    const dialogStatus=el('p',null,'rd-status');dialogStatus.setAttribute('role','status');dialogStatus.setAttribute('aria-live','polite');
    const dialogBody=el('div');dialogBody.id='rd-body';
    let status = dialogStatus;
    let body = dialogBody;
    let mountedHost = null;
    const scroll=el('div',null,'rd-scroll');scroll.append(dialogStatus,dialogBody);
    const names={Library:'Library',Appearance:'Appearance',Parametric:'Parametric EQ',Visualization:'Audio visualization',Practice:'Practice',Editor:'Audio editor',Broadcasts:'Radio & podcasts',Files:'Tags & files',Accounts:'Accounts',Setup:'Getting started',Layouts:'Layouts',Glass:'Glass settings',Settings:'Settings & logs'};
    const navigation=el('label',null,'rd-nav');
    navigation.append(el('span','Switch tool'));
    const toolPicker=el('select');
    for(const [key,name] of Object.entries(names)){
        const option=el('option',name);option.value=key;toolPicker.append(option);
    }
    navigation.append(toolPicker);
    toolPicker.addEventListener('change',()=>open(toolPicker.value));
    const setupFooter = el('div', null, 'rd-setup-footer');
    setupFooter.hidden = true;
    dialog.append(head,navigation,scroll,setupFooter);document.body.append(dialog);
    let pageTicket=0,selected=new Set(),appearance={},peaks=null,trackKey='',waveTicket=0,full=null,fullTimer=null,lastFocus;
    let refreshLayout, refreshVisualization, refreshPractice, refreshEditor;
    window.addEventListener('resize', () => refreshLayout?.());
    const settingsPanel=document.getElementById('tab-settings');
    const card=el('section',null,'settings-block');card.id='roadmap-tools-card';
    card.append(el('h3','More settings'));
    const categories=el('div',null,'settings-category-grid');card.append(categories);
    for(const [key,name] of Object.entries(names)) {
        if(key!=='Setup') button(name,()=>open(key),categories).dataset.settingsPage=key;
    }
    settingsPanel?.querySelector('.settings-scroll')?.prepend(card);
    dialog.addEventListener('close',()=>{
        if(dialog.open)return;
        refreshLayout = refreshVisualization = refreshPractice = refreshEditor = undefined;
        if (clickMode === 'count') stopClick();
        stopEditorPreview?.();
        stopEditorPreview = undefined;
        pageTicket++;settingsPanel?.classList.remove('settings-detail-open');lastFocus?.focus({preventScroll:true});
    });
    dialog.addEventListener('keydown',event=>{
        if(event.key!=='Escape'||dialog.dataset.embedded!=='true'||event.defaultPrevented)return;
        event.preventDefault();
        event.stopPropagation();
        dialog.close();
    });
    function unmount() {
        refreshLayout = refreshVisualization = refreshPractice = refreshEditor = undefined;
        if (clickMode === 'count') stopClick();
        stopEditorPreview?.();
        stopEditorPreview = undefined;
        pageTicket++;
        if (mountedHost) mountedHost.replaceChildren();
        mountedHost = null;
        body = dialogBody;
        status = dialogStatus;
    }

    async function mount(page, hostEl) {
        if (actions.isLocked() || !hostEl || !pages[page]) return;
        if (dialog.open) dialog.close();
        unmount();
        mountedHost = hostEl;
        hostEl.replaceChildren();
        const wrap = el('div', null, 'rd-inline-tool');
        const inlineStatus = el('p', null, 'rd-status');
        inlineStatus.setAttribute('role', 'status');
        inlineStatus.setAttribute('aria-live', 'polite');
        const inlineBody = el('div', null, 'rd-inline-body');
        wrap.append(inlineStatus, inlineBody);
        hostEl.append(wrap);
        status = inlineStatus;
        body = inlineBody;
        const ticket = ++pageTicket;
        try {
            await pages[page](ticket);
        } catch (error) {
            if (ticket === pageTicket) inlineStatus.textContent = error.message;
        }
    }

    async function open(page='Library') {
        if(actions.isLocked())return;
        const setupPage = page === 'Setup';
        if (!setupPage && actions.canOpenSettings && !actions.canOpenSettings()) return;
        if (!setupPage && window.settingsNavigation?.hasInlineTool?.(page)) {
            if (!settingsPanel.classList.contains('show')) actions.tab('settings');
            await window.settingsNavigation.openToolInline(page);
            return;
        }
        const embedded = !setupPage;
        const opener=dialog.open?lastFocus:document.activeElement;
        if(!settingsPanel.classList.contains('show'))actions.tab('settings');
        if(dialog.open && (dialog.dataset.embedded==='true')!==embedded) dialog.close();
        const opening=!dialog.open;
        if(opening){
            lastFocus=opener;
            await new Promise(r=>setTimeout(r,80));
            dialog.dataset.embedded=String(embedded);
            if(embedded){settingsPanel.append(dialog);settingsPanel.classList.add('settings-detail-open');dialog.show();}
            else {document.body.append(dialog);dialog.showModal();}
        }
        closeButton.textContent=embedded?'Back to settings':'Close';
        closeButton.hidden = navigation.hidden = setupPage;
        setupFooter.hidden = !setupPage;
        setupFooter.replaceChildren();
        dialog.classList.toggle('rd-onboarding', setupPage);
        unmount();
        const ticket=++pageTicket;body.replaceChildren();status.textContent='';heading.textContent=names[page]||page;
        toolPicker.value=page;
        scroll.scrollTop=0;
        if(opening)heading.focus({preventScroll:true});
        try{await pages[page](ticket);}catch(error){if(ticket===pageTicket)status.textContent=error.message;}
    }
    function isCurrent(ticket){return (dialog.open || Boolean(mountedHost && mountedHost.isConnected)) && ticket===pageTicket;}
    function paths(){const list=[...selected];return list.length?list:actions.track()?.filePath?[actions.track().filePath]:[];}
    const pages={Library:library,Appearance:appearancePage,Parametric:parametricPage,Visualization:visualizationPage,Practice:practice,Editor:editor,Broadcasts:broadcasts,Files:filePage,Accounts:accounts,Setup:setup,Layouts:layouts,Glass:()=>actions.renderGlass(body),Settings:settingsPage};
    async function library(ticket) {
        const page = el('div', null, 'rd-library-page');
        const mainCol = el('div', null, 'rd-library-main');
        const sideCol = el('aside', null, 'rd-library-side');
        const controlsCard = el('section', null, 'rd-audio-section rd-library-controls');
        const controls = row(controlsCard);
        const query = field('Search', 'search', '', controls);
        const sort = select('Sort', [['title','Title'],['artist','Artist'],['album','Album'],['rating','Rating'],['added','Added'],['played','Played'],['duration','Duration']], controls);
        const view = select('Browse', [['tracks','Songs'],['artist','Artists'],['album','Albums'],['genre','Genres'],['folders','Folders'],['history','History'],['duplicates','Possible duplicates'],['smart','Smart playlists'],['playlists','Saved playlists']], controls);
        const desc = button('Reverse order', () => { descending = !descending; refresh(); }, controls);
        let descending = false, rules = {}, folder = '', total = 0, ticketQuery = 0;

        const selection = el('section', null, 'rd-audio-section rd-library-selection');
        selection.append(el('h3', 'Selection & queue'));
        const count = el('p', null, 'rd-audio-note');
        count.setAttribute('role', 'status');
        const selectedPreview = el('ul', null, 'rd-selection-preview');
        selection.append(count, selectedPreview);
        const bulk = row(selection);
        const playSelection = button('Play selection', () => actions.playPaths([...selected]), bulk);
        playSelection.classList.add('rd-btn-primary');
        const queueSelection = button('Queue selection', async () => {
            for (const file of selected) await actions.enqueue(file);
        }, bulk);
        const clearSelection = button('Clear selection', () => {
            selected.clear();
            anchor = null;
            paintSelection();
        }, bulk);
        sideCol.append(selection);

        const list = el('div', null, 'rd-results');
        list.tabIndex = 0;
        list.setAttribute('aria-label', 'Library results');
        mainCol.append(controlsCard, list);
        page.append(mainCol, sideCol);
        body.append(page);

        function paintSelection() {
            if (selected.size) {
                count.textContent = `${selected.size} selected · Shared with Tags & organizer.`;
                if (selected.size > 50) count.textContent += ' Select up to 50 for batch tag editing.';
            } else {
                count.textContent = 'Select songs to play, queue, or edit in Tags & organizer.';
            }
            playSelection.disabled = queueSelection.disabled = clearSelection.disabled = !selected.size;
            selectedPreview.replaceChildren();
            const items = [...selected];
            for (const file of items.slice(0, 6)) {
                const li = el('li', file.split(/[\\/]/).at(-1));
                li.title = file;
                selectedPreview.append(li);
            }
            if (items.length > 6) selectedPreview.append(el('li', `+${items.length - 6} more`, 'rd-selection-more'));
            for (const item of list.querySelectorAll('.rd-track')) {
                const checked = selected.has(item.dataset.path);
                item.classList.toggle('selected', checked);
                item.querySelector('input').checked = checked;
            }
        }
        let timer,lastStart=-1,currentRows=[],anchor=null;
        function choose(p,index,event){if(event.shiftKey&&anchor!==null){for(const r of currentRows.filter(r=>r.index>=Math.min(index,anchor)&&r.index<=Math.max(index,anchor)))selected.add(r.filePath);}
            else if(selected.has(p))selected.delete(p);else selected.add(p);anchor=index;paintSelection();}
        async function render(start=0){
            const request=++ticketQuery;
            const data=await call('catalog',{query:query.value,sort:sort.value,desc:descending,rules,folder,offset:start,limit:40});
            if(!isCurrent(ticket)||request!==ticketQuery)return;
            total=data.total;lastStart=start;currentRows=data.rows.map((r,i)=>({...r,index:start+i}));
            const top=el('div');top.style.height=start*56+'px';const frag=document.createDocumentFragment();frag.append(top);
            for(const r of currentRows){const item=el('div',null,'rd-track');item.dataset.path=r.filePath;
                const check=el('input');check.type='checkbox';check.checked=selected.has(r.filePath);check.setAttribute('aria-label','Select '+(r.title||r.basename));
                check.addEventListener('click',e=>choose(r.filePath,r.index,e));item.append(check);
                const label=el('span',r.title||r.basename,'rd-label');label.title=r.filePath;label.append(el('small',[r.artist,r.album,r.rating?'Rating '+r.rating:''].filter(Boolean).join(' · ')));item.append(label);
                button('Edit tags',()=>{dialog.close();actions.editTags(r.filePath);},item);button('Play',()=>actions.playPaths([r.filePath]),item);button('+',()=>actions.enqueue(r.filePath),item).setAttribute('aria-label','Queue '+(r.title||r.basename));frag.append(item);
            }
            const bottom=el('div');bottom.style.height=Math.max(0,total-start-data.rows.length)*56+'px';frag.append(bottom);list.replaceChildren(frag);
            status.textContent=`${total} songs`;
            paintSelection();
        }
        async function refresh(reset=true){if(!isCurrent(ticket))return;if(reset){list.scrollTop=0;lastStart=-1;}await render(Math.max(0,Math.floor(list.scrollTop/56)-5));}
        list.addEventListener('scroll',()=>{if(view.value!=='tracks')return;clearTimeout(timer);timer=setTimeout(()=>{
            const start=Math.max(0,Math.floor(list.scrollTop/56)-5);if(Math.abs(start-lastStart)>=5)render(start).catch(e=>status.textContent=e.message);},80);});
        query.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>{view.value='tracks';rules={};folder='';refresh();},180);});
        sort.addEventListener('change',()=>refresh());
        view.addEventListener('change',async()=>{
            try{
                ticketQuery++;rules={};folder='';list.scrollTop=0;list.replaceChildren();
                if(view.value==='tracks')return refresh();
                if(['artist','album','genre'].includes(view.value)){
                    const kind=view.value,groups=await call('groups',kind);if(!isCurrent(ticket))return;
                    if(!groups.length){
                        list.append(el('p',`No ${kind}s found in the indexed library yet.`,'rd-audio-note'));
                        status.textContent=`0 ${kind}s`;
                        return;
                    }
                    status.textContent=`${groups.length} ${kind}${groups.length===1?'':'s'}`;
                    const grid=el('div',null,'rd-grid');list.append(grid);let index=0;
                    const loadGroupFiles=async name=>{
                        const files=await call('groupTracks',{kind,name});
                        if(!files.length) status.textContent=`No playable songs found for ${name}.`;
                        return files;
                    };
                    // Art loading stays bounded along with the page; groups are paged in the UI.
                    const show=async()=>{for(const g of groups.slice(index,index+40)){
                        const card=el('div',null,'rd-group-card');
                        const openBtn=button(`${g.name} (${g.count})`,()=>{rules={[kind]:g.name};view.value='tracks';refresh();},card);
                        openBtn.classList.add('rd-group-open');
                        const groupActions=el('div',null,'rd-group-actions');
                        const playBtn=button('Play',async()=>{
                            const files=await loadGroupFiles(g.name);
                            if(files.length){await actions.playPaths(files);status.textContent=`Playing ${files.length} songs from ${g.name}.`;}
                        },groupActions);
                        playBtn.setAttribute('aria-label',`Play ${g.name}`);
                        const queueBtn=button('+ Queue',async()=>{
                            const files=await loadGroupFiles(g.name);
                            if(files.length){for(const file of files)await actions.enqueue(file);status.textContent=`Added ${files.length} songs from ${g.name} to queue.`;}
                        },groupActions);
                        queueBtn.setAttribute('aria-label',`Add ${g.name} to queue`);
                        const selectBtn=button('Select',async()=>{
                            const files=await loadGroupFiles(g.name);
                            if(files.length){for(const file of files)selected.add(file);paintSelection();status.textContent=`Selected ${files.length} songs from ${g.name}.`;}
                        },groupActions);
                        selectBtn.setAttribute('aria-label',`Select all songs from ${g.name}`);
                        card.append(groupActions);
                        grid.append(card);
                        api.getMetadata(g.filePath).then(m=>{if(m.cover&&isCurrent(ticket)){const img=el('img');img.src=m.cover;img.alt='';openBtn.prepend(img);}}).catch(()=>{});
                    }index+=40;};await show();if(groups.length>40)button('More',show,list);
                }else if(view.value==='folders'){
                    const branch=async(parent,target)=>{
                        const folders=await call('folderChildren',parent);if(!isCurrent(ticket))return;
                        for(const f of folders){const details=el('details'),summary=el('summary',`${f.name.split(/[\\/]/).filter(Boolean).at(-1)||f.name} (${f.count})`);
                            details.append(summary);target.append(details);
                            button('Browse songs',()=>{folder=f.name;view.value='tracks';refresh();},details);
                            if(f.hasChildren){const children=el('div');children.style.paddingInlineStart='12px';details.append(children);
                                let loaded=false;details.addEventListener('toggle',()=>{if(details.open&&!loaded){loaded=true;branch(f.name,children).catch(e=>status.textContent=e.message);}});}
                        }
                    };await branch('',list);
                }else if(view.value==='history'){
                    for(const r of await call('history'))button(`${new Date(r.playedAt).toLocaleString()} · ${r.title||r.filePath.split(/[\\/]/).pop()} · ${r.outcome}`,()=>actions.playPaths([r.filePath]),list);
                }else if(view.value==='duplicates'){
                    list.append(el('p','Candidates share title, artist and rounded duration. Review the files before deleting anything.'));
                    for(const group of await call('duplicates')){list.append(el('h3',group[0].title));for(const r of group)button(r.filePath,()=>api.showFileInFolder(r.filePath),list);}
                }else if(view.value==='smart'){
                    const fields=row(list),name=field('Name','text','',fields),genre=field('Genre','text','',fields),rating=field('Minimum rating','number','4',fields),days=field('Unplayed days','number','30',fields);
                    button('Save smart playlist',async()=>{await call('smartSave',{name:name.value,rules:{genre:genre.value,minRating:Number(rating.value),unplayedDays:Number(days.value)}});view.dispatchEvent(new Event('change'));},list);
                    for(const p of await call('smartList')){const r=row(list);button(p.name,()=>{rules=p.rules;view.value='tracks';refresh();},r);button('Delete',async()=>{await call('smartDelete',p.id);view.dispatchEvent(new Event('change'));},r);}
                }else{
                    for(const p of await api.playlistList()){const r=row(list);button(p.name,async()=>actions.playPaths((await api.playlistTracks(p.id)).map(t=>t.filePath)),r);
                        const n=field('Copy name','text',p.name+' copy',r);button('Duplicate',async()=>{await call('playlistDuplicate',{id:p.id,name:n.value});view.dispatchEvent(new Event('change'));},r);
                        button('Edit order',async()=>{const tracks=await api.playlistTracks(p.id);list.replaceChildren();
                            const paint=()=>{list.replaceChildren();tracks.forEach((t,i)=>{const rowEl=row(list);rowEl.append(el('span',t.title||t.filePath.split(/[\\/]/).pop()));
                                window.DockIcons.iconButton(button('Move up',()=>{if(i){[tracks[i-1],tracks[i]]=[tracks[i],tracks[i-1]];paint();}},rowEl),'up','Move up');
                                window.DockIcons.iconButton(button('Move down',()=>{if(i<tracks.length-1){[tracks[i+1],tracks[i]]=[tracks[i],tracks[i+1]];paint();}},rowEl),'down','Move down');});
                                button('Save order',async()=>{await call('playlistReorder',{id:p.id,paths:tracks.map(t=>t.filePath)});status.textContent='Playlist order saved.';},list);};paint();},r);
                    }
                }
            }catch(e){status.textContent=e.message;}
        });await refresh();
    }
    function applyAppearance(value){
        const previousWaveform = appearance.waveform;
        appearance=value||{};
        const root=document.documentElement;
        const tokens={accent:'accent',bg:'bg',text:'text',surface:'surface-2','text-muted':'text-3'};
        for(const key of Object.values(tokens))root.style.removeProperty('--'+key);
        for(const [key,color] of Object.entries(appearance.theme||{}))root.style.setProperty('--'+tokens[key],color);
        let custom = document.getElementById('rd-custom-style');
        if (!custom) {
            custom = el('style');
            custom.id = 'rd-custom-style';
            document.head.append(custom);
        }
        const trimmedCss = String(appearance.css || '').trim();
        custom.textContent = trimmedCss
            ? `${trimmedCss}\n/* custom styling override */\n#tab-settings .rd-inline-tool, #tab-settings .rd-inline-tool * { }`
            : '';
        if (!trimmedCss) {
            custom.textContent = '';
        }
        visual.hidden=!appearance.visualizer||appearance.visualizer==='none';wave.hidden=!appearance.waveform;
        if (previousWaveform !== appearance.waveform) {
            peaks = null;
            trackKey = '';
            waveTicket++;
        }
        updateArtAccent();
    }
    async function appearancePage(){
        const page = el('div', null, 'rd-audio-page rd-appearance');
        const accentCard = el('section', null, 'rd-audio-section');
        accentCard.append(el('h3', 'Accent color'));
        const accent = field('Accent color', 'color', appearance.theme?.accent || '#1ed760', accentCard);

        const artRow = el('div', null, 'rd-field rd-switch-field');
        const artLabel = el('span', 'Accent from album art');
        const artSwitch = el('label', null, 'rd-switch');
        const art = document.createElement('input');
        art.type = 'checkbox';
        art.checked = Boolean(appearance.artAccent);
        const artSlider = el('span', null, 'rd-switch-slider');
        artSwitch.append(art, artSlider);
        artRow.append(artLabel, artSwitch);
        accentCard.append(artRow);

        const displayRow = el('div', null, 'rd-row rd-actions-right');
        button('Now Playing full screen', () => nowPlaying(), displayRow);

        const customCard = el('section', null, 'rd-audio-section');
        customCard.append(el('h3', 'Custom overrides'));
        const palette = field('Theme JSON (optional)', 'textarea', JSON.stringify(appearance.theme || {}, null, 2), customCard);
        palette.spellcheck = false;
        const paletteError = el('p', '', 'rd-audio-note rd-support-feedback');
        paletteError.setAttribute('role', 'alert');
        customCard.append(paletteError);
        const css = field('Local custom CSS (optional)', 'textarea', appearance.css || '', customCard);
        css.spellcheck = false;
        const actionsRow = el('div', null, 'rd-row rd-actions-right');
        const saveBtn = button('Apply and save', async () => {
            paletteError.textContent = '';
            paletteError.dataset.state = '';
            palette.removeAttribute('aria-invalid');
            let theme;
            try {
                const rawPalette = palette.value.trim();
                theme = rawPalette ? JSON.parse(rawPalette) : {};
                if (!theme || typeof theme !== 'object' || Array.isArray(theme)) {
                    throw new Error('Theme JSON must be a JSON object.');
                }
            } catch (error) {
                const message = error?.message || 'Invalid Theme JSON.';
                paletteError.textContent = `Invalid Theme JSON: ${message}`;
                paletteError.dataset.state = 'error';
                palette.setAttribute('aria-invalid', 'true');
                status.textContent = 'Fix Theme JSON before saving.';
                palette.focus();
                return;
            }
            theme.accent = accent.value;
            try {
                applyAppearance(await call('appearanceSave', {
                    ...appearance,
                    visualizer: appearance.visualizer || 'none',
                    artAccent: art.checked,
                    theme,
                    css: css.value.trim(),
                }));
                status.textContent = css.value.trim()
                    ? 'Appearance saved with custom CSS override.'
                    : 'Appearance saved using default styling.';
            } catch (error) {
                status.textContent = error?.message || 'Failed to save appearance.';
            }
        }, actionsRow);
        saveBtn.classList.add('rd-btn-primary');

        page.append(accentCard, customCard);
        body.append(page);
    }

    function visualizationPage() {
        const page = el('div', null, 'rd-audio-page rd-visualization');

        const waveformCard = el('section', null, 'rd-audio-section rd-visual-waveform-card');
        waveformCard.append(el('h3', 'Waveform seek bar'));
        const shapeRow = el('div', null, 'rd-field rd-switch-field');
        const shapeLabel = el('span', 'Show waveform seek bar');
        const shapeSwitch = el('label', null, 'rd-switch');
        const shape = document.createElement('input');
        shape.type = 'checkbox';
        shape.checked = Boolean(appearance.waveform);
        const shapeSlider = el('span', null, 'rd-switch-slider');
        shapeSwitch.append(shape, shapeSlider);
        shapeRow.append(shapeLabel, shapeSwitch);
        waveformCard.append(shapeRow, el('p', 'FFmpeg generates a waveform for supported tracks.', 'rd-audio-note'));

        const preview = el('section', null, 'rd-audio-section rd-visual-preview-card');
        preview.append(el('h3', 'Visualizer preview'));
        const canvas = el('canvas', null, 'rd-visual-preview');
        canvas.width = 512;
        canvas.height = 120;
        canvas.setAttribute('aria-hidden', 'true');
        const previewLabel = el('p', null, 'rd-audio-note');
        preview.append(canvas, previewLabel);

        const controls = el('section', null, 'rd-audio-section rd-visual-controls-card');
        controls.append(el('h3', 'Player display'));
        const mode = select('Visualizer',
            [['none','Off'],['spectrum','Spectrum'],['scope','Oscilloscope'],['vu','VU meter'],['spectrogram','Spectrogram']], controls);
        mode.value = appearance.visualizer || 'none';
        const controlsRow = el('div', null, 'rd-row rd-actions-right');
        const saveVisBtn = button('Apply and save', async () => {
            applyAppearance(await call('appearanceSave', {...appearance, visualizer:mode.value, waveform:shape.checked}));
            status.textContent = 'Visualization saved.';
        }, controlsRow);
        saveVisBtn.classList.add('rd-btn-primary');
        button('Now Playing full screen', () => nowPlaying(), controlsRow);
        controls.append(controlsRow);

        const sample = {
            frequencyBinCount: 128,
            getByteTimeDomainData(values) {
                const phase = performance.now() / 160;
                for (let i = 0; i < values.length; i++) {
                    values[i] = 128 + 65 * Math.sin(i / 10 + phase) + 18 * Math.sin(i / 4 - phase);
                }
            },
            getByteFrequencyData(values) {
                const phase = performance.now() / 240;
                for (let i = 0; i < values.length; i++) {
                    values[i] = 170 * Math.exp(-i / 55) * (0.65 + 0.35 * Math.sin(i / 5 + phase));
                }
            },
        };
        refreshVisualization = () => {
            const active = mode.value !== 'none';
            canvas.hidden = !active;
            const live = Boolean(engine.analyser && engine.isPlaying());
            const label = active ? (live ? 'Live audio' : 'Sample signal') : 'Visualizer off';
            if (previewLabel.textContent !== label) previewLabel.textContent = label;
            if (active) drawVisual(canvas, mode.value, live ? engine.analyser : sample);
        };
        mode.addEventListener('change', () => {
            canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
            refreshVisualization?.();
        });
        page.append(waveformCard, preview, controls);
        body.append(page);
        refreshVisualization();
    }
    const parametric=new window.RhythmParametric.Parametric(engine,actions.equalizer);
    let bpm = 120;
    let clickTimer, clickMode, clickRun = 0, countRemaining = 0;
    const clickNodes = new Set();

    function stopClick() {
        clickRun++;
        clearInterval(clickTimer);
        clickTimer = clickMode = undefined;
        countRemaining = 0;
        for (const oscillator of clickNodes) {
            oscillator.disconnect();
            oscillator.stop();
        }
        clickNodes.clear();
        refreshPractice?.();
    }

    function click(at, strong) {
        if (engine.muted || !engine.volume) return;
        const ctx = engine.ctx;
        const oscillator = ctx.createOscillator();
        const envelope = ctx.createGain();
        oscillator.frequency.value = strong ? 1200 : 800;
        envelope.gain.setValueAtTime(0, at);
        envelope.gain.linearRampToValueAtTime(0.06 * Math.min(1, engine.volume), at + 0.002);
        envelope.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
        oscillator.connect(envelope);
        envelope.connect(engine.practiceBus);
        clickNodes.add(oscillator);
        oscillator.onended = () => {
            clickNodes.delete(oscillator);
            oscillator.disconnect();
            envelope.disconnect();
        };
        oscillator.start(at);
        oscillator.stop(at + 0.05);
    }

    async function startPracticeClick(mode) {
        stopClick();
        const countIn = mode === 'count';
        if (actions.isLocked() || !actions.canControl() || (countIn && !actions.track()?.filePath)) return;
        if (countIn) engine.interrupt();
        const run = clickRun;
        const ticket = engine.ticket;
        engine._ensureGraph();
        const ctx = engine.ctx;
        const current = () => run === clickRun && ticket === engine.ticket &&
            !actions.isLocked() && actions.canControl();

        clickMode = mode;
        countRemaining = countIn ? 4 : 0;
        refreshPractice?.();
        try {
            if (ctx.state !== 'running') await ctx.resume();
            if (!current()) {
                if (run === clickRun) stopClick();
                return;
            }
            engine.resumeAuxOutputs();
            let nextBeat = ctx.currentTime + 0.06;
            let beat = 0;
            const countInterval = 60 / (bpm * engine.rate);
            const end = nextBeat + 4 * countInterval;
            const schedule = () => {
                if (run !== clickRun) return;
                if (!current() || ctx.state !== 'running') {
                    stopClick();
                    return;
                }
                const now = ctx.currentTime;
                if (countIn && now >= end) {
                    stopClick();
                    engine.play();
                    return;
                }
                // A suspended renderer can miss beats. Resume without a burst.
                if (!countIn && nextBeat < now) nextBeat = now + 0.02;
                while (nextBeat < now + 0.10 && (!countIn || beat < 4)) {
                    if (nextBeat >= now) click(nextBeat, beat % 4 === 0);
                    beat++;
                    nextBeat += countIn ? countInterval : 60 / (bpm * engine.rate);
                }
                if (countIn) {
                    const remaining = Math.min(4, Math.ceil((end - now) / countInterval));
                    if (countRemaining !== remaining) {
                        countRemaining = remaining;
                        refreshPractice?.();
                    }
                }
            };
            clickTimer = setInterval(schedule, 25);
            schedule();
        } catch (error) {
            if (run === clickRun) stopClick();
            throw error;
        }
    }

    function practiceTime(seconds) {
        const tenths = Math.floor(Math.max(0, seconds) * 10);
        return Math.floor(tenths / 600) + ':' +
            String(Math.floor(tenths / 10) % 60).padStart(2, '0') + '.' + tenths % 10;
    }

    async function practice(ticket) {
        const savedTempo = Number(await api.getStoreValue('practiceTempo', 120));
        if (!isCurrent(ticket)) return;
        if (Number.isFinite(savedTempo) && savedTempo >= 30 && savedTempo <= 300) bpm = Math.round(savedTempo);

        const page = el('div', null, 'rd-audio-page rd-practice');
        function section(title) {
            const card = el('section', null, 'rd-audio-section');
            card.append(el('h3', title));
            page.append(card);
            return card;
        }
        const transport = section('Playback');
        const trackName = el('p', null, 'rd-practice-track');
        transport.append(trackName);
        const position = field('Playback position', 'range', '0', transport);
        position.min = '0';
        position.step = '0.1';
        const clock = el('p', null, 'rd-audio-note');
        const playbackActions = row(transport);
        playbackActions.classList.add('rd-practice-playback-actions');
        playbackActions.append(clock);
        const seekPractice = seconds => {
            if (!actions.canControl()) return;
            const loop = engine.getLoop();
            if (loop.start != null && (seconds < loop.start || seconds >= loop.end)) actions.clearAbRange();
            engine.seek(seconds);
        };
        position.addEventListener('input', () => {
            seekPractice(Number(position.value));
            refreshPractice?.();
        });
        const togglePlayback = button('Play', () => {
            if (actions.canControl()) actions.transport('play-pause');
        }, playbackActions);

        const tempoCard = section('Tempo & count-in');
        const tempoFields = row(tempoCard);
        tempoFields.classList.add('rd-practice-tempo-fields');
        const speed = field('Playback speed (×)', 'number', String(engine.rate), tempoFields);
        speed.min = '0.5';
        speed.max = '2';
        speed.step = '0.05';
        speed.addEventListener('change', () => {
            if (actions.canControl() && Number.isFinite(speed.valueAsNumber)) {
                actions.setRate(Math.max(0.5, Math.min(2, speed.valueAsNumber)));
            }
            speed.value = String(engine.rate);
            refreshPractice?.();
        });
        const tempo = field('Track tempo (BPM)', 'number', String(bpm), tempoFields);
        tempo.min = '30';
        tempo.max = '300';
        tempo.step = '1';
        tempo.addEventListener('change', () => {
            if (Number.isFinite(tempo.valueAsNumber)) {
                bpm = Math.max(30, Math.min(300, Math.round(tempo.valueAsNumber)));
                api.setStoreValue('practiceTempo', bpm);
            }
            tempo.value = String(bpm);
            refreshPractice?.();
        });
        const clickControls = row(tempoCard);
        const resetSpeed = button('Reset to 1×', () => {
            if (actions.canControl()) actions.setRate(1);
            refreshPractice?.();
        }, clickControls);
        const metronome = button('Start metronome', () => clickMode === 'metronome' ? stopClick() :
            startPracticeClick('metronome'), clickControls);
        const countIn = button('Four-beat count-in', () => clickMode === 'count' ? stopClick() :
            startPracticeClick('count'), clickControls);
        const clickNote = el('p', null, 'rd-audio-note');
        clickNote.setAttribute('role', 'status');
        tempoCard.append(clickNote);

        const range = section('A–B loop');
        const rangeNote = el('p', null, 'rd-audio-note');
        rangeNote.setAttribute('role', 'status');
        range.append(rangeNote);
        const loopControls = row(range);
        const markA = button('Set A', () => {
            actions.markAbStart();
            status.textContent = '';
            refreshPractice?.();
        }, loopControls);
        const markB = button('Set B', () => {
            if (!actions.markAbEnd()) {
                status.textContent = 'Move the playhead more than half a second past A, then set B.';
                return;
            }
            status.textContent = '';
            refreshPractice?.();
        }, loopControls);
        const clearLoop = button('Clear loop', () => {
            actions.clearAbRange();
            status.textContent = '';
            refreshPractice?.();
        }, loopControls);

        const bookmarks = section('Bookmarks');
        const cueForm = row(bookmarks);
        const label = field('Bookmark name', 'text', '', cueForm);
        label.placeholder = 'Cue';
        label.maxLength = 100;
        const save = button('Save current position', () => saveBookmark(), cueForm);
        const cues = el('ul', null, 'rd-practice-bookmarks');
        const bookmarkNote = el('p', null, 'rd-audio-note');
        bookmarks.append(bookmarkNote, cues);
        body.append(page);

        let bookmarkPath, bookmarkRevision = 0, saving = false;
        const trackPath = () => {
            const track = actions.track();
            return track?.filePath && !track.isStream ? track.filePath : '';
        };
        async function showBookmarks(filePath) {
            const revision = ++bookmarkRevision;
            cues.replaceChildren();
            bookmarkNote.textContent = filePath ? 'Loading bookmarks…' : 'Open a local track to save bookmarks.';
            if (!filePath) return;
            try {
                const marks = await call('bookmarks', filePath);
                if (!isCurrent(ticket) || revision !== bookmarkRevision) return;
                bookmarkNote.textContent = marks.length ? '' : 'No bookmarks for this track.';
                for (const mark of marks) {
                    const item = el('li');
                    const name = mark.label || 'Cue';
                    const jump = button(name + ' · ' + practiceTime(mark.seconds), () => {
                        if (trackPath() === filePath) {
                            seekPractice(mark.seconds);
                            refreshPractice?.();
                        }
                    }, item);
                    jump.className = 'rd-bookmark-jump';
                    button('Delete', async () => {
                        if (trackPath() !== filePath || !actions.canControl()) return;
                        await call('bookmarkDelete', mark.id);
                        if (!isCurrent(ticket) || trackPath() !== filePath) return;
                        await showBookmarks(filePath);
                        save.focus();
                    }, item).setAttribute('aria-label', 'Delete bookmark ' + name);
                    cues.append(item);
                }
            } catch (error) {
                if (isCurrent(ticket) && revision === bookmarkRevision) bookmarkNote.textContent = error.message;
            }
        }

        async function saveBookmark() {
            const filePath = trackPath();
            if (!filePath || !actions.canControl() || saving || !engine.duration()) return;
            saving = true;
            save.disabled = true;
            try {
                await call('bookmark', {filePath, seconds: engine.seek(), label: label.value.trim() || 'Cue'});
                if (!isCurrent(ticket) || trackPath() !== filePath) return;
                label.value = '';
                await showBookmarks(filePath);
            } finally {
                saving = false;
                refreshPractice?.();
            }
        }
        label.addEventListener('keydown', event => {
            if (event.key === 'Enter' && !save.disabled) {
                event.preventDefault();
                save.click();
            }
        });

        const setText = (element, text) => {
            if (element.textContent !== text) element.textContent = text;
        };
        refreshPractice = () => {
            if (!isCurrent(ticket)) return;
            const track = actions.track();
            const canControl = !actions.isLocked() && actions.canControl();
            const loaded = Boolean(track?.filePath) && engine.state !== 'idle' && engine.state !== 'error';
            const duration = loaded ? engine.duration() : 0;
            const positionSeconds = duration ? engine.seek() : 0;
            const loop = engine.getLoop();
            const pending = actions.pendingAbStart();
            const filePath = trackPath();
            const trackTitle = loaded ? track.title || track.basename || 'Current track' : 'No track loaded';
            setText(trackName, trackTitle);
            togglePlayback.disabled = !canControl || !loaded || engine.isBusy();
            setText(togglePlayback, engine.isPlaying() ? 'Pause' : 'Play');
            position.disabled = !canControl || !duration;
            position.max = String(duration || 0);
            if (!position.matches(':active')) position.value = String(positionSeconds);
            const time = practiceTime(positionSeconds) + ' / ' + practiceTime(duration);
            if (clock.textContent !== time) {
                clock.textContent = time;
                position.setAttribute('aria-valuetext', time);
            }

            speed.disabled = resetSpeed.disabled = tempo.disabled = !canControl || clickMode === 'count';
            if (document.activeElement !== speed) speed.value = String(engine.rate);
            metronome.disabled = !canControl;
            countIn.disabled = !canControl || !loaded || engine.isBusy();
            setText(metronome, clickMode === 'metronome' ? 'Stop metronome' : 'Start metronome');
            setText(countIn, clickMode === 'count' ? 'Cancel count-in' : 'Four-beat count-in');
            const tempoStatus = clickMode === 'count' ? countRemaining + ' beats until playback' :
                (clickMode ? 'Metronome on · ' : 'Click tempo · ') + Math.round(bpm * engine.rate) + ' BPM';
            if (clickNote.textContent !== tempoStatus) clickNote.textContent = tempoStatus;

            markA.disabled = !canControl || !duration;
            markB.disabled = markA.disabled || pending == null;
            clearLoop.disabled = !canControl || (pending == null && loop.start == null);
            const loopStatus = loop.start != null ? 'Looping ' + practiceTime(loop.start) + ' to ' + practiceTime(loop.end) :
                pending != null ? 'A set at ' + practiceTime(pending) + '. Move to the end and set B.' :
                    'Set A at the start of the passage and B at the end.';
            if (rangeNote.textContent !== loopStatus) rangeNote.textContent = loopStatus;

            save.disabled = label.disabled = !canControl || !filePath || !duration;
            save.disabled ||= saving;
            for (const control of cues.querySelectorAll('button')) control.disabled = !canControl;
            if (filePath !== bookmarkPath) {
                bookmarkPath = filePath;
                label.value = '';
                showBookmarks(filePath);
            }
        };
        refreshPractice();
    }

    function parametricPage() {
        const {validate, autoEQ} = window.RhythmParametric;
        const page = el('div', null, 'rd-audio-page rd-parametric');
        const preview = el('section', null, 'rd-audio-section rd-parametric-preview');
        preview.append(el('h3', 'Frequency response'));
        const response = el('canvas', null, 'rd-response');
        response.width = 600;
        response.height = 140;
        response.setAttribute('aria-label', 'Preview of the filter response from 20 Hz to 20 kHz');
        const axis = el('div', null, 'rd-chart-axis');
        for (const tick of ['20 Hz', '200 Hz', '2 kHz', '20 kHz']) axis.append(el('span', tick));
        const activeState = el('p', null, 'rd-audio-note');
        activeState.setAttribute('role', 'status');
        const chart = el('div', null, 'rd-response-chart');
        const levels = el('div', null, 'rd-response-levels');
        levels.setAttribute('aria-hidden', 'true');
        for (const tick of ['+18 dB', '0 dB', '−18 dB']) levels.append(el('span', tick));
        chart.append(levels, response, axis);
        preview.append(chart, activeState);

        const editor = el('section', null, 'rd-audio-section rd-parametric-editor');
        editor.append(el('h3', 'Gain and filters'));
        const preamp = field('Preamp (dB)', 'number', '', editor);
        preamp.min = '-36';
        preamp.max = '0';
        preamp.step = 'any';
        preamp.required = true;
        const filterList = el('div', null, 'rd-filter-list');
        const empty = el('p', 'No filters yet.', 'rd-audio-note');
        let rows = [];

        const toolbar = el('div', null, 'rd-row rd-actions-right');
        const addButton = button('Add filter', () => {
            addFilter({type:'peaking', frequency:1000, gain:0, q:1}).focus();
            updatePreview();
        }, toolbar);
        const applyButton = button('Apply parametric EQ', () => {
            parametric.apply({...readDraft(), enabled:true});
            api.setStoreValue('parametricEQ', parametric.state);
            api.setStoreValue('equalizer', actions.equalizer.toJSON());
            actions.renderEqualizer();
            updatePreview();
            status.textContent = 'Parametric EQ applied and saved.';
        }, toolbar);
        applyButton.classList.add('rd-btn-primary');
        button('Bypass parametric EQ', () => {
            parametric.apply({...parametric.state, enabled:false});
            api.setStoreValue('parametricEQ', parametric.state);
            updatePreview();
            status.textContent = 'Parametric EQ bypassed.';
        }, toolbar);
        preview.append(toolbar);
        preview.append(el('p', 'Applying parametric EQ turns off the 10-band equalizer.', 'rd-audio-note'));
        editor.append(filterList, empty);

        const importPanel = el('section', null, 'rd-audio-section rd-profile-import');
        importPanel.append(el('h3', 'Import or copy a profile'));
        const format = select('Profile format', [['autoeq','AutoEQ text'], ['json','JSON']], importPanel);
        const profile = field('Profile text', 'textarea', '', importPanel);
        profile.placeholder = 'Paste a profile here';
        const importActions = el('div', null, 'rd-row rd-actions-right');
        button('Load into editor', () => {
            loadDraft(format.value === 'autoeq' ? autoEQ(profile.value) : validate(JSON.parse(profile.value)));
            status.textContent = 'Profile loaded into the editor.';
        }, importActions);
        button('Copy JSON', async () => {
            await api.copyToClipboard(JSON.stringify(readDraft(), null, 2));
            status.textContent = 'Profile JSON copied.';
        }, importActions);
        importPanel.append(importActions);

        function addFilter(band) {
            const card = el('fieldset', null, 'rd-filter');
            const title = el('legend');
            const fields = el('div', null, 'rd-filter-fields');
            card.append(title, fields);
            const type = select('Filter type', [['peaking','Peaking'], ['lowshelf','Low shelf'], ['highshelf','High shelf']], fields);
            type.value = band.type;
            const numbers = {};
            for (const [key, label, min, max] of [
                ['frequency', 'Frequency (Hz)', 10, 22000], ['gain', 'Gain (dB)', -24, 24], ['q', 'Q', 0.1, 20],
            ]) {
                const input = field(label, 'number', band[key], fields);
                input.min = String(min);
                input.max = String(max);
                input.step = 'any';
                input.required = true;
                numbers[key] = input;
            }
            const entry = {card, title, type, numbers};
            const remove = button('Remove', () => {
                const index = rows.indexOf(entry);
                rows.splice(index, 1);
                card.remove();
                (rows[index]?.type || rows[index - 1]?.type || addButton).focus();
                updatePreview();
            }, card);
            entry.remove = remove;
            rows.push(entry);
            filterList.append(card);
            return type;
        }

        function readDraft() {
            if (!preamp.checkValidity() || rows.some(({numbers}) => Object.values(numbers).some(input => !input.checkValidity()))) {
                throw new Error('Check the preamp and filter values.');
            }
            return validate({enabled:parametric.state.enabled, preamp:preamp.valueAsNumber, bands:rows.map(({type, numbers}) => ({
                type:type.value, frequency:numbers.frequency.valueAsNumber, gain:numbers.gain.valueAsNumber, q:numbers.q.valueAsNumber,
            }))});
        }

        function loadDraft(value) {
            preamp.value = String(value.preamp);
            filterList.replaceChildren();
            rows = [];
            value.bands.forEach(addFilter);
            updatePreview();
        }

        function updatePreview() {
            rows.forEach(({title, remove}, index) => {
                title.textContent = `Filter ${index + 1}`;
                remove.setAttribute('aria-label', `Remove filter ${index + 1}`);
            });
            empty.hidden = rows.length > 0;
            addButton.disabled = rows.length >= 16;
            const ctx = response.getContext('2d');
            const {width, height} = response;
            ctx.clearRect(0, 0, width, height);
            const style = getComputedStyle(document.documentElement);
            ctx.strokeStyle = style.getPropertyValue('--line-strong');
            ctx.beginPath();
            for (const y of [height / 4, height / 2, height * 3 / 4]) {
                ctx.moveTo(0, y);
                ctx.lineTo(width, y);
            }
            ctx.stroke();
            const applied = parametric.state.enabled ? 'Parametric EQ active' : 'Parametric EQ bypassed';
            if (!editor.querySelector(':invalid')) {
                const points = Float32Array.from({length:300}, (_, index) => 20 * (1000 ** (index / 299)));
                const values = parametric.response(points, readDraft());
                ctx.strokeStyle = style.getPropertyValue('--accent');
                ctx.lineWidth = 3;
                ctx.beginPath();
                values.forEach((value, index) => {
                    const gain = Math.max(-36, Math.min(36, 20 * Math.log10(value)));
                    const x = index / (values.length - 1) * width;
                    const y = height / 2 - gain / 36 * (height / 2 - 4);
                    if (index) ctx.lineTo(x, y); else ctx.moveTo(x, y);
                });
                ctx.stroke();
                ctx.lineWidth = 1;
                activeState.textContent = applied + ' · Preview of editor settings';
            } else {
                activeState.textContent = applied + ' · Enter valid filter values to preview';
            }
        }

        editor.addEventListener('input', updatePreview);
        editor.addEventListener('change', updatePreview);
        page.append(preview, editor, importPanel);
        body.append(page);
        loadDraft(parametric.state);
    }
    let editorSource, editState, editUndo = [], stopEditorPreview, editorProgress;
    api.onMediaToolsProgress(({seconds}) => editorProgress?.(seconds));

    async function editor(ticket) {
        const page = el('div', null, 'rd-audio-page rd-editor');
        body.append(page);
        const card = (parent, title) => {
            const section = el('section', null, 'rd-audio-section');
            section.append(el('h3', title));
            parent.append(section);
            return section;
        };

        const source = card(page, 'Source audio');
        const sourceText = el('p', editorSource ? editorSource.title + ' · ' + practiceTime(editorSource.duration) :
            'Choose a local audio file, or use the current track.', 'rd-audio-note');
        source.append(sourceText);
        const sourceButtons = row(source);
        const choose = button('Choose audio…', () => loadSource(), sourceButtons);
        const track = actions.track();
        const current = button('Use current track', () => {
            const latest = actions.track();
            if (latest?.filePath && !latest.isStream) return loadSource(latest.filePath);
        }, sourceButtons);
        current.disabled = !track?.filePath || track.isStream;
        const workspace = el('div', null, 'rd-audio-page');
        page.append(workspace);
        let sourceLoading = false, exporting = false, drawing = 0, preview, previewTimer, stopPreviewButton;
        let peaks = null, selectedIndex = 0, dragStart = null, dragEnd = null;

        function stopPreview() {
            clearInterval(previewTimer);
            if (stopPreviewButton) stopPreviewButton.disabled = true;
            if (!preview) return;
            preview.pause();
            preview.removeAttribute('src');
            preview.load();
            preview = undefined;
        }
        stopEditorPreview = stopPreview;
        refreshEditor = () => {
            const latest = actions.track();
            current.disabled = exporting || sourceLoading || !latest?.filePath || latest.isStream;
        };

        async function loadSource(filePath) {
            if (sourceLoading) return;
            sourceLoading = choose.disabled = current.disabled = true;
            status.textContent = filePath ? 'Reading the track…' : 'Choose a source file…';
            try {
                const result = await api.timelineSource(filePath);
                if (!isCurrent(ticket)) return;
                if (result.canceled) { status.textContent = ''; return; }
                if (!result.ok) throw new Error(result.error);
                stopPreview();
                if (editorSource?.filePath !== result.filePath || editorSource.duration !== result.duration) {
                    editState = {filePath: result.filePath, pitch: 0, sections: [newSection(0, result.duration)]};
                    editUndo = [];
                    selectedIndex = 0;
                }
                editorSource = result;
                sourceText.textContent = result.title + ' · ' + practiceTime(result.duration);
                status.textContent = '';
                renderWorkspace();
            } finally {
                sourceLoading = choose.disabled = false;
                if (isCurrent(ticket)) refreshEditor?.();
            }
        }

        function newSection(start, end) {
            return {start, end, gain: 0, fadeIn: 0, fadeOut: 0};
        }
        function remember() {
            editUndo.push(structuredClone(editState));
            if (editUndo.length > 50) editUndo.shift();
        }
        function renderWorkspace() {
            workspace.replaceChildren();
            peaks = null;
            dragStart = dragEnd = null;
            const sourceForWave = editorSource;
            const revision = ++drawing;
            const duration = editorSource.duration;
            const waveCard = card(workspace, 'Waveform');
            const canvas = el('canvas', null, 'rd-editor-wave');
            canvas.width = 640;
            canvas.height = 140;
            canvas.setAttribute('role', 'img');
            canvas.setAttribute('aria-label', 'Audio waveform. Drag to select a range, or enter the start and end below.');
            waveCard.append(canvas);
            const selection = el('p', '', 'rd-editor-selection');
            waveCard.append(selection);
            const waveNote = el('p', 'Loading waveform…', 'rd-audio-note');
            waveNote.setAttribute('role', 'status');
            waveCard.append(waveNote);

            const editCard = card(workspace, 'Sections');
            const sectionList = row(editCard);
            const fields = el('div', null, 'rd-editor-fields');
            editCard.append(fields);
            const edits = row(editCard);
            const add = button('Add section', () => {
                remember();
                editState.sections.push(newSection(0, duration));
                selectedIndex = editState.sections.length - 1;
                paintFields();
            }, edits);
            const addAB = button('Add A–B loop', () => {
                const loop = engine.getLoop();
                if (actions.track()?.filePath !== editState.filePath || loop.start == null || loop.end == null)
                    throw new Error('Set an A–B loop on the source track first.');
                remember();
                editState.sections.push(newSection(loop.start, loop.end));
                selectedIndex = editState.sections.length - 1;
                paintFields();
            }, edits);
            const addAtPlayhead = button('Add from playhead', () => {
                const start = engine.seek();
                if (actions.track()?.filePath !== editState.filePath || start >= duration)
                    throw new Error('Move the source track’s playhead to the start of the new section.');
                remember();
                editState.sections.push(newSection(start, duration));
                selectedIndex = editState.sections.length - 1;
                paintFields();
            }, edits);
            const move = button('Move earlier', () => {
                remember();
                const sections = editState.sections;
                [sections[selectedIndex - 1], sections[selectedIndex]] = [sections[selectedIndex], sections[selectedIndex - 1]];
                selectedIndex--;
                paintFields();
            }, edits);
            const remove = button('Remove section', () => {
                remember();
                editState.sections.splice(selectedIndex, 1);
                selectedIndex = Math.max(0, selectedIndex - 1);
                paintFields();
            }, edits);
            const undo = button('Undo', () => {
                editState = editUndo.pop();
                selectedIndex = Math.min(selectedIndex, editState.sections.length - 1);
                pitch.value = editState.pitch;
                paintFields();
            }, edits);
            const previewButtons = row(editCard);
            const play = button('Preview source range', () => {
                stopPreview();
                if (engine.isPlaying()) engine.pause();
                const {start, end} = editState.sections[selectedIndex];
                const player = new Audio(window.RhythmAudio.toFileURL(editState.filePath));
                preview = player;
                stopPreviewButton.disabled = false;
                player.volume = Math.min(1, engine.volume);
                player.muted = engine.muted;
                player.addEventListener('loadedmetadata', async () => {
                    if (preview !== player) return;
                    try {
                        if (engine.outputDeviceId && typeof player.setSinkId === 'function')
                            await player.setSinkId(engine.outputDeviceId);
                        if (preview !== player) return;
                        player.currentTime = start;
                        await player.play();
                        if (preview === player) previewTimer = setInterval(() => {
                            if (player.currentTime >= end) stopPreview();
                        }, 20);
                    } catch (error) {
                        if (preview === player) { stopPreview(); status.textContent = error.message; }
                    }
                }, {once: true});
                player.addEventListener('ended', () => { if (preview === player) stopPreview(); }, {once: true});
                player.addEventListener('error', () => {
                    if (preview !== player) return;
                    stopPreview();
                    status.textContent = 'This source cannot be previewed by the player. You can still try exporting it.';
                }, {once: true});
            }, previewButtons);
            stopPreviewButton = button('Stop preview', stopPreview, previewButtons);
            stopPreviewButton.disabled = true;

            const exportCard = card(workspace, 'Export audio');
            const pitch = field('Pitch shift (semitones)', 'number', editState.pitch, exportCard);
            pitch.min = '-12';
            pitch.max = '12';
            pitch.step = '1';
            const format = select('Export format', [['.flac','FLAC'],['.wav','WAV'],['.mp3','MP3'],['.m4a','M4A'],['.ogg','OGG']], exportCard);
            const exportActions = row(exportCard);
            const exportNote = el('p', '', 'rd-audio-note');
            exportNote.setAttribute('role', 'status');
            const exportButton = button('Export edited audio…', async () => {
                stopPreview();
                exporting = true;
                choose.disabled = current.disabled = true;
                cancel.disabled = false;
                exportNote.textContent = 'Choose a filename for the export…';
                refresh();
                const progress = seconds => {
                    if (isCurrent(ticket)) exportNote.textContent = 'Exporting · ' + practiceTime(seconds || 0);
                };
                editorProgress = progress;
                try {
                    const result = await api.timelineExport({...structuredClone(editState), extension:format.value});
                    if (isCurrent(ticket)) exportNote.textContent = result.canceled ? 'Export cancelled.' :
                        result.ok ? 'Exported ' + practiceTime(result.duration) + ' of audio.' : result.error;
                } finally {
                    if (editorProgress === progress) editorProgress = undefined;
                    exporting = false;
                    cancel.disabled = true;
                    if (isCurrent(ticket)) {
                        choose.disabled = false;
                        refreshEditor?.();
                        refresh();
                    }
                }
            }, exportActions);
            const cancel = button('Cancel export', async () => {
                if (await api.mediaToolsCancel()) exportNote.textContent = 'Cancelling export…';
            }, exportActions);
            cancel.disabled = true;
            exportCard.append(exportNote);
            pitch.addEventListener('change', () => {
                remember();
                editState.pitch = pitch.valueAsNumber;
                refresh();
            });

            const fix = number => Math.min(duration, Math.round(number * 1000) / 1000);
            const validRange = section => Number.isFinite(section.start) && Number.isFinite(section.end) &&
                section.start >= 0 && section.end > section.start && section.end <= duration + 0.001;
            function draw() {
                if (!canvas.isConnected || revision !== drawing) return;
                const context = canvas.getContext('2d');
                const style = getComputedStyle(canvas);
                const {width, height} = canvas;
                context.clearRect(0, 0, width, height);
                const section = editState.sections[selectedIndex];
                const range = dragStart === null ? section : {start:Math.min(dragStart,dragEnd),end:Math.max(dragStart,dragEnd)};
                selection.textContent = validRange(range) ? range.start.toFixed(3) + ' s – ' + range.end.toFixed(3) + ' s' :
                    'Select a valid range';
                if (validRange(range)) {
                    context.fillStyle = style.getPropertyValue('--accent');
                    context.globalAlpha = 0.22;
                    context.fillRect(range.start / duration * width, 0, (range.end - range.start) / duration * width, height);
                    context.globalAlpha = 1;
                }
                context.fillStyle = style.getPropertyValue('--text-2');
                if (!peaks) { context.fillRect(0, height / 2, width, 1); return; }
                const step = width / peaks.length;
                for (let i = 0; i < peaks.length; i++) {
                    const amplitude = Math.max(1, peaks[i] * height * 0.88);
                    context.fillRect(i * step, (height - amplitude) / 2, Math.max(1, step - 0.25), amplitude);
                }
            }

            function refresh() {
                const section = editState.sections[selectedIndex];
                const valid = editState.sections.every(item => validRange(item) &&
                    Number.isFinite(item.gain) && item.gain >= -36 && item.gain <= 12 &&
                    Number.isFinite(item.fadeIn) && Number.isFinite(item.fadeOut) &&
                    item.fadeIn >= 0 && item.fadeOut >= 0 && item.fadeIn + item.fadeOut <= item.end - item.start);
                play.disabled = exporting || !validRange(section);
                exportButton.disabled = exporting || !valid || !Number.isFinite(editState.pitch) || Math.abs(editState.pitch) > 12;
                undo.disabled = exporting || !editUndo.length;
                add.disabled = exporting || editState.sections.length >= 32;
                addAB.disabled = addAtPlayhead.disabled = add.disabled || actions.track()?.filePath !== editState.filePath;
                remove.disabled = exporting || editState.sections.length <= 1;
                move.disabled = exporting || selectedIndex === 0;
                pitch.disabled = format.disabled = exporting;
                for (const control of [...fields.querySelectorAll('input'), ...sectionList.querySelectorAll('button')])
                    control.disabled = exporting;
                if (!exporting && exportButton.disabled) exportNote.textContent = 'Check section boundaries, gain, fades, and pitch.';
                else if (exportNote.textContent.startsWith('Check section')) exportNote.textContent = '';
                draw();
            }
            function paintFields() {
                stopPreview();
                sectionList.replaceChildren();
                fields.replaceChildren();
                editState.sections.forEach((_section, index) => {
                    button('Section ' + (index + 1), () => {
                        selectedIndex = index;
                        paintFields();
                    }, sectionList).setAttribute('aria-pressed', String(index === selectedIndex));
                });
                const section = editState.sections[selectedIndex];
                for (const [key,label,min,max] of [
                    ['start','Start (s)',0,duration],['end','End (s)',0,duration],
                    ['gain','Gain (dB)',-36,12],['fadeIn','Fade in (s)',0,duration],['fadeOut','Fade out (s)',0,duration],
                ]) {
                    const input = field(label, 'number', section[key], fields);
                    input.min = String(min);
                    input.max = String(max);
                    input.step = 'any';
                    input.addEventListener('change', () => {
                        if (key === 'start' || key === 'end') stopPreview();
                        remember();
                        section[key] = input.valueAsNumber;
                        refresh();
                    });
                }
                refresh();
            }

            const timeAt = event => {
                const bounds = canvas.getBoundingClientRect();
                return fix(duration * Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)));
            };
            canvas.addEventListener('pointerdown', event => {
                if (exporting || event.button !== 0 || dragStart !== null) return;
                canvas.setPointerCapture(event.pointerId);
                dragStart = dragEnd = timeAt(event);
                draw();
            });
            canvas.addEventListener('pointermove', event => {
                if (dragStart === null) return;
                dragEnd = timeAt(event);
                draw();
            });
            canvas.addEventListener('pointerup', event => {
                if (dragStart === null) return;
                const end = timeAt(event);
                if (Math.abs(end - dragStart) >= 0.01) {
                    remember();
                    Object.assign(editState.sections[selectedIndex], {start:Math.min(dragStart,end),end:Math.max(dragStart,end)});
                }
                dragStart = dragEnd = null;
                paintFields();
            });
            canvas.addEventListener('lostpointercapture', () => {
                dragStart = dragEnd = null;
                draw();
            });

            paintFields();
            api.timelineWaveform(sourceForWave.filePath).then(result => {
                if (!isCurrent(ticket) || revision !== drawing) return;
                if (!result.ok) { waveNote.textContent = result.error + ' Use the time fields to select a range.'; return; }
                peaks = result.peaks;
                waveNote.textContent = 'Drag to set the range for the selected section.';
                draw();
            }).catch(error => {
                if (isCurrent(ticket) && revision === drawing) waveNote.textContent = error.message;
            });
        }
        if (editorSource) renderWorkspace();
        else if (!current.disabled) await loadSource(track.filePath);
    }
    async function filePage(ticket){
        const page = el('div', null, 'rd-files-page');
        const sidebar = el('aside', null, 'rd-files-sidebar');
        const workspace = el('div', null, 'rd-files-workspace');
        page.append(sidebar, workspace);
        body.append(page);

        const section = el('section', null, 'rd-audio-section rd-file-selection-card');
        const selectionHeading = el('h3', 'Selected tracks');
        const files = el('div', null, 'rd-file-track-list');
        const names = el('ul');
        files.append(names);
        const selectionActions = row(section);
        const clearBtn = button('Clear selection', () => {
            selected.clear();
            renderSelection();
            renderWorkspace();
            renderPickerResults();
        }, selectionActions);

        const pickerWrap = el('div', null, 'rd-inline-picker');
        const pickerSearch = field('Pick tracks from library', 'search', '', pickerWrap);
        pickerSearch.placeholder = 'Search title, artist, album…';
        const pickerList = el('div', null, 'rd-inline-picker-list');
        pickerWrap.append(pickerList);
        section.append(selectionHeading, files, selectionActions, pickerWrap);
        sidebar.append(section);

        let pickerTimer = null;
        let pickerQueryTicket = 0;
        let currentPickerRows = [];

        function renderSelection() {
            const list = paths();
            selectionHeading.textContent = list.length
                ? `${list.length} ${selected.size ? 'selected' : 'current'} ${list.length === 1 ? 'track' : 'tracks'}`
                : 'Choose tracks to edit';
            names.replaceChildren();
            for (const file of list) {
                const item = el('li', file.split(/[\\/]/).at(-1));
                item.title = file;
                names.append(item);
            }
            files.hidden = !list.length;
            clearBtn.hidden = !selected.size;
            return list;
        }

        async function renderPickerResults() {
            const req = ++pickerQueryTicket;
            try {
                const data = await call('catalog', {query: pickerSearch.value, sort: 'title', limit: 20, offset: 0});
                if (!isCurrent(ticket) || req !== pickerQueryTicket) return;
                currentPickerRows = data.rows || [];
                pickerList.replaceChildren();
                if (!currentPickerRows.length) {
                    pickerList.append(el('p', 'No matching tracks in library.', 'rd-audio-note'));
                    return;
                }
                for (const r of currentPickerRows) {
                    const item = el('label', null, 'rd-inline-picker-row');
                    const check = el('input');
                    check.type = 'checkbox';
                    check.checked = selected.has(r.filePath);
                    check.addEventListener('change', () => {
                        if (check.checked) selected.add(r.filePath);
                        else selected.delete(r.filePath);
                        renderSelection();
                        renderWorkspace();
                    });
                    const meta = el('span', r.title || r.basename, 'rd-inline-picker-meta');
                    meta.title = r.filePath;
                    if (r.artist || r.album) meta.append(el('small', [r.artist, r.album].filter(Boolean).join(' · ')));
                    item.append(check, meta);
                    pickerList.append(item);
                }
            } catch (_) {
                pickerList.replaceChildren();
            }
        }

        pickerSearch.addEventListener('input', () => {
            clearTimeout(pickerTimer);
            pickerTimer = setTimeout(() => renderPickerResults(), 160);
        });

        let workspaceTicket = 0;
        async function renderWorkspace() {
            const req = ++workspaceTicket;
            workspace.replaceChildren();
            const list = paths();
            if (!list.length || list.length > 50) {
                const emptyCard = el('section', null, 'rd-audio-section');
                emptyCard.append(
                    el('h3', 'Tag editor & organizer'),
                    el('p', 'Select between 1 and 50 tracks using the inline picker or Library browser to edit tags or organize files.', 'rd-audio-note')
                );
                workspace.append(emptyCard);
                status.textContent = 'Select between 1 and 50 tracks to edit.';
                return;
            }
            const form = el('div', null, 'rd-audio-section');
            form.append(el('h3', 'Changes'));
            workspace.append(form);
            const mode=select('Operation',[['tags','Edit shared tags'],['fromFilename','Tags from filename'],['organise','Organize filenames and folders']], form);
            const inputs={};const fields=row(form);for(const key of ['artist','title','album','genre','year','track'])inputs[key]=field(key[0].toUpperCase()+key.slice(1),'text','',fields);
            const template=field('Filename pattern','text','%artist% - %title%',form),destination=field('Destination folder','text','',form);destination.readOnly=true;
            const chooseDestination = button('Choose destination',async()=>{
                const picked = await call('folderPick');
                if (picked) { destination.value = picked; invalidate(); }
            },form);
            function showOperation() {
                fields.hidden = mode.value !== 'tags';
                template.parentElement.hidden = mode.value === 'tags';
                destination.parentElement.hidden = chooseDestination.hidden = mode.value !== 'organise';
            }
            mode.addEventListener('change', showOperation);
            showOperation();

            const review = el('section', null, 'rd-audio-section');
            review.append(el('h3', 'Preview changes'));
            const preview = el('div', 'Create a preview before applying changes.', 'rd-file-preview');
            review.append(preview);
            const controls = el('div', null, 'rd-row rd-actions-right');
            review.append(controls);
            workspace.append(review);

            let releaseId='',cover=null;
            const lookupCard = el('section', null, 'rd-audio-section');
            lookupCard.append(el('h3', 'Online metadata lookup'));
            const matchesHost = el('div', null, 'rd-match-list');
            const showMatches = results => {
                if (!isCurrent(ticket) || req !== workspaceTicket) return;
                matchesHost.replaceChildren();
                for (const r of results) {
                    button(`${r.artist} — ${r.title} (${r.album}, ${r.year || ''})`, () => {
                        for (const key of Object.keys(inputs)) if (r[key]) inputs[key].value = r[key];
                        releaseId = r.releaseId;
                        invalidate();
                        status.textContent = 'Match copied into the preview fields. Review before saving.';
                    }, matchesHost);
                }
            };
            const lookup = el('div', null, 'rd-row rd-actions-right');
            button('Look up current song', async () => {
                showMatches(await call('musicBrainz', actions.track() || {}));
            }, lookup);
            button('Identify by audio', async () => showMatches(await call('acoustID', list[0])), lookup);
            button('Fetch cover for chosen match', async () => {
                const result = await call('coverArt', releaseId);
                if (!isCurrent(ticket) || req !== workspaceTicket) return;
                cover = result;
                invalidate();
                const image = el('img');
                image.src = `data:${cover.mimeType};base64,${cover.data}`;
                image.alt = 'Cover to apply';
                image.width = 96;
                matchesHost.append(image);
                status.textContent = 'Cover added to the next tag preview.';
            }, lookup);
            lookupCard.append(lookup, matchesHost);
            workspace.append(lookupCard);

            const presets = await call('tagPresetsGet');
            if (!isCurrent(ticket) || req !== workspaceTicket) return;
            const presetCard = el('section', null, 'rd-audio-section');
            presetCard.append(el('h3', 'Tag presets'));
            const preset = select('Saved tag preset', [['', 'Choose'], ...presets.map(p => [p.name, p.name])], presetCard);
            preset.addEventListener('change', () => {
                const p = presets.find(p => p.name === preset.value);
                if (p) for (const [key, value] of Object.entries(p.values)) if (inputs[key]) inputs[key].value = value;
                invalidate();
            });
            const presetName = field('Preset name', 'text', '', presetCard);
            const values = () => Object.fromEntries(Object.entries(inputs).filter(([, v]) => v.value !== '').map(([k, v]) => [k, v.value]));
            const presetActions = el('div', null, 'rd-row rd-actions-right');
            button('Save tag preset', async () => {
                await call('tagPresetSave', {name: presetName.value, values: values()});
                status.textContent = 'Preset saved.';
            }, presetActions);
            presetCard.append(presetActions);
            workspace.append(presetCard);

            let journal = null;
            let revision = 0;
            function invalidate() {
                revision++;
                journal = null;
                apply.disabled = true;
                preview.textContent = 'Create a fresh preview to review your edits.';
            }
            const create = button('Preview changes', async () => {
                invalidate();
                const request = revision;
                create.disabled = true;
                try {
                    const result = await call('filePreview', {files:list, mode:mode.value, values:values(),
                        template:template.value, destination:destination.value, cover});
                    if (!isCurrent(ticket) || req !== workspaceTicket || request !== revision) return;
                    journal = result;
                    preview.replaceChildren();
                    for (const change of result.rows) {
                        const item = el('div', null, 'rd-file-change');
                        const name = el('strong', change.filePath.split(/[\\/]/).at(-1));
                        name.title = change.filePath;
                        item.append(name);
                        if (change.target) item.append(el('p', change.target));
                        for (const [key, value] of Object.entries(change.values || {})) {
                            item.append(el('p', `${key}: ${value}`));
                        }
                        if (change.cover) item.append(el('p', 'Replace cover art'));
                        preview.append(item);
                    }
                    apply.disabled = false;
                    status.textContent = `Preview ready for ${result.rows.length} tracks.`;
                } finally { create.disabled = false; }
            }, controls);
            const apply = button('Apply this preview', async () => {
                const id = journal?.id;
                if (!id) return;
                apply.disabled = create.disabled = true;
                journal = null;
                try {
                    const result = await call('fileApply', id);
                    if (!isCurrent(ticket) || req !== workspaceTicket) return;
                    preview.replaceChildren(...result.rows.map(change => el('p',
                        `${change.filePath.split(/[\\/]/).at(-1)} · ${change.error || change.state}`)));
                    status.textContent = result.state === 'done' ? 'Changes saved. Undo is available below.' :
                        'Some files need attention. Review the result before continuing.';
                    await refreshUndoList();
                } finally { create.disabled = false; }
            }, controls);
            apply.classList.add('rd-btn-primary');
            apply.disabled = true;
            form.addEventListener('input', invalidate);
            form.addEventListener('change', invalidate);

            const undoCard = el('section', null, 'rd-audio-section');
            undoCard.append(el('h3', 'Recent changes & undo'));
            const undoList = el('div', null, 'rd-match-list');
            const undoActions = row(undoCard);
            async function refreshUndoList() {
                const journals = await call('fileJournals');
                if (!isCurrent(ticket) || req !== workspaceTicket) return;
                undoList.replaceChildren();
                const undoable = journals.filter(j => ['done', 'partial'].includes(j.state));
                if (!undoable.length) {
                    undoList.append(el('p', 'No recent batch changes to undo.', 'rd-audio-note'));
                    return;
                }
                for (const j of undoable) {
                    button(`Undo ${j.mode} · ${new Date(j.createdAt).toLocaleString()} · ${j.count} songs`, async () => {
                        await call('fileUndo', j.id);
                        status.textContent = 'Changes undone.';
                        await refreshUndoList();
                    }, undoList);
                }
            }
            button('Refresh undo list', () => refreshUndoList(), undoActions);
            undoCard.append(undoList);
            workspace.append(undoCard);
            await refreshUndoList();
        }

        renderSelection();
        await Promise.all([renderWorkspace(), renderPickerResults()]);
    }
    let activeEpisode = null, episodeSaveAt = 0, broadcastPage = 'radio';

    function saveEpisodePosition() {
        if (!activeEpisode || actions.track()?.filePath !== activeEpisode.filePath || engine.isBusy()) return;
        episodeSaveAt = Date.now();
        call('podcastPositionSet', {
            url: activeEpisode.url, seconds: engine.hasEnded() ? 0 : engine.seek(),
        }).catch(() => {});
    }

    function playRadio(station) {
        saveEpisodePosition();
        actions.playStream(station.url, station.title, station.link);
        activeEpisode = null;
        dialog.close();
    }

    function watchBroadcastPlayback(filePath, start) {
        return new Promise((resolve, reject) => {
            const complete = error => {
                clearTimeout(timer);
                unsubscribe();
                if (error) reject(error);
                else resolve();
            };
            const onState = () => {
                if (actions.track()?.filePath !== filePath) return;
                if (engine.isPlaying()) complete();
                else if (engine.state === 'error') complete(new Error('Could not play this audio. Check the source and try again.'));
            };
            const unsubscribe = engine.on('statechange', onState);
            const timer = setTimeout(() => complete(new Error('Playback did not start in time. Check the connection and try again.')), 12000);
            Promise.resolve().then(start).then(onState, complete);
        });
    }

    function broadcasts(ticket) {
        const page = el('div', null, 'rd-audio-page rd-broadcasts');
        body.append(page);
        const navigationRow = row(page);
        navigationRow.classList.add('rd-broadcast-nav');
        navigationRow.setAttribute('role', 'group');
        navigationRow.setAttribute('aria-label', 'Broadcast type');
        const panel = el('div', null, 'rd-audio-page');
        page.append(panel);
        let viewRevision = 0;

        function card(title) {
            const section = el('section', null, 'rd-audio-section');
            section.append(el('h3', title));
            panel.append(section);
            return section;
        }
        function note(parent, text = '') {
            const message = el('p', text, 'rd-audio-note rd-broadcast-note');
            message.setAttribute('role', 'status');
            parent.append(message);
            return message;
        }
        function describe(target, text, state = '') {
            target.textContent = text;
            target.dataset.state = state;
        }
        async function action(button, message, loading, work) {
            if (button.disabled) return;
            button.disabled = true;
            describe(message, loading, 'loading');
            try { await work(); }
            catch (error) { describe(message, error.message, 'error'); }
            finally { button.disabled = false; }
        }
        function publicAddress(value, label) {
            try {
                const url = new URL(value.trim());
                if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
            } catch (_) { /* Show the same form hint for invalid and unsupported addresses. */ }
            throw new Error('Enter a public HTTPS ' + label + ' address.');
        }
        const radioTab = button('Radio', () => show('radio'), navigationRow);
        const podcastTab = button('Podcasts', () => show('podcasts'), navigationRow);
        function show(view) {
            const revision = ++viewRevision;
            const active = () => isCurrent(ticket) && revision === viewRevision;
            broadcastPage = view;
            radioTab.setAttribute('aria-pressed', String(view === 'radio'));
            podcastTab.setAttribute('aria-pressed', String(view === 'podcasts'));
            panel.replaceChildren();
            if (view === 'radio') radioPage(active);
            else podcastPage(active);
        }

        function radioPage(active) {
            const browse = card('Find stations');
            const search = field('Station name', 'search', '', browse);
            search.placeholder = 'Search Radio Browser';
            const searchButtons = row(browse);
            const resultMessage = note(browse, 'Search by name or browse popular stations.');
            const results = el('ul', null, 'rd-broadcast-list');
            browse.append(results);
            const lookup = button('Search', () => searchStations(search.value.trim(), lookup), searchButtons);
            const popular = button('Browse popular', () => searchStations('', popular), searchButtons);
            search.addEventListener('keydown', event => {
                if (event.key === 'Enter' && !lookup.disabled) {
                    event.preventDefault();
                    lookup.click();
                }
            });

            const saved = card('Saved stations');
            const savedMessage = note(saved, 'Loading saved stations…');
            const savedList = el('ul', null, 'rd-broadcast-list');
            saved.append(savedList);

            const direct = card('Direct stream');
            const stationName = field('Station name (optional)', 'text', '', direct);
            const address = field('Stream address', 'url', '', direct);
            address.placeholder = 'https://station.example/stream';
            const directActions = row(direct);
            const directMessage = note(direct);
            const directPlay = button('Play stream', () => action(directPlay, directMessage, 'Connecting…', async () => {
                await startStation({url:publicAddress(address.value, 'audio stream'),title:stationName.value.trim() || 'Radio'}, directMessage);
            }), directActions);
            const directSave = button('Save station', () => action(directSave, directMessage, 'Saving…', async () => {
                await saveStation({url:publicAddress(address.value, 'audio stream'),title:stationName.value.trim() || 'Radio'}, directMessage);
            }), directActions);

            let stations = [], found = [], starting = false, searching = false;
            async function startStation(station, message) {
                if (starting) throw new Error('A station is already connecting.');
                starting = true;
                try {
                    const url = publicAddress(station.url, 'audio stream');
                    saveEpisodePosition();
                    await watchBroadcastPlayback(url, () => {
                        actions.playStream(url,station.title);
                        activeEpisode = null;
                    });
                    if (active()) describe(message, 'Playing ' + station.title + '.', 'success');
                } finally { starting = false; }
            }
            async function saveStation(station, message) {
                const next = await call('radioSave', station);
                if (!active()) return;
                stations = next;
                renderSaved();
                renderResults();
                describe(message, 'Station saved.', 'success');
            }
            function stationRow(station, list, isSaved) {
                const item = el('li', null, 'rd-broadcast-item');
                item.append(el('strong', station.title));
                if (station.country) item.append(el('small', station.country));
                const controls = row(item);
                const feedback = note(item);
                const play = button('Play', () => action(play, feedback, 'Connecting…',
                    () => startStation(station, feedback)), controls);
                play.setAttribute('aria-label', 'Play ' + station.title);
                if (isSaved) {
                    const remove = button('Remove', () => action(remove, feedback, 'Removing…', async () => {
                        stations = await call('radioDelete', station.url);
                        if (!active()) return;
                        renderSaved();
                        renderResults();
                        describe(savedMessage, 'Station removed.', 'success');
                    }), controls);
                    remove.setAttribute('aria-label', 'Remove ' + station.title);
                } else {
                    const alreadySaved = stations.some(item => item.url === station.url);
                    const save = button(alreadySaved ? 'Saved' : 'Save', () => action(save, feedback, 'Saving…',
                        () => saveStation(station, resultMessage)), controls);
                    save.disabled = alreadySaved;
                    save.setAttribute('aria-label', (alreadySaved ? 'Saved ' : 'Save ') + station.title);
                }
                list.append(item);
            }
            function renderSaved() {
                savedList.replaceChildren();
                describe(savedMessage, stations.length ? '' : 'No saved stations. Save one from search or add its stream address.');
                for (const station of stations) stationRow(station, savedList, true);
            }
            function renderResults() {
                results.replaceChildren();
                for (const station of found) stationRow(station, results, false);
            }
            async function searchStations(query, trigger) {
                if (searching) return;
                searching = true;
                found = [];
                renderResults();
                await action(trigger, resultMessage, 'Searching Radio Browser…', async () => {
                    found = await call('radioSearch', query);
                    if (!active()) return;
                    renderResults();
                    describe(resultMessage, found.length ? found.length + ' stations found.' : 'No stations found. Try another name.');
                });
                searching = false;
            }
            call('radioList').then(list => {
                if (!active()) return;
                stations = list;
                renderSaved();
                renderResults();
            }).catch(error => { if (active()) describe(savedMessage, error.message, 'error'); });
        }

        function podcastPage(active) {
            const add = card('Follow a podcast');
            const feed = field('RSS or Atom feed address', 'url', '', add);
            feed.placeholder = 'https://podcast.example/feed.xml';
            const addActions = row(add);
            const addMessage = note(add);
            const follow = button('Follow podcast', () => action(follow, addMessage, 'Loading feed…', async () => {
                const podcast = await call('podcastSubscribe', publicAddress(feed.value, 'podcast feed'));
                if (!active()) return;
                feed.value = '';
                openFeeds.add(podcast.url);
                await refresh();
                describe(addMessage, 'Following ' + podcast.title + '.', 'success');
            }), addActions);

            const library = card('Followed podcasts');
            const libraryMessage = note(library, 'Loading followed podcasts…');
            const shows = el('div', null, 'rd-podcast-list');
            library.append(shows);
            const openFeeds = new Set();
            let loadingEpisode = false;
            async function refresh() {
                const podcasts = await call('podcastList');
                if (!active()) return;
                shows.replaceChildren();
                describe(libraryMessage, podcasts.length ? '' : 'No followed podcasts. Add a feed to browse its episodes.');
                for (const podcast of podcasts) {
                    const details = el('details', null, 'rd-podcast-show');
                    const title = el('summary', podcast.title + ' · ' + podcast.episodes.length + ' episodes');
                    details.append(title);
                    details.open = openFeeds.has(podcast.url);
                    details.addEventListener('toggle', () => {
                        if (details.open) openFeeds.add(podcast.url);
                        else openFeeds.delete(podcast.url);
                    });
                    const controls = row(details);
                    const showMessage = note(details);
                    const update = button('Refresh feed', () => action(update, showMessage, 'Refreshing feed…', async () => {
                        const updated = await call('podcastSubscribe', podcast.url);
                        if (!active()) return;
                        openFeeds.add(updated.url);
                        await refresh();
                        describe(libraryMessage, 'Updated ' + updated.title + '.', 'success');
                    }), controls);
                    const unfollow = button('Unfollow', () => action(unfollow, showMessage, 'Removing podcast…', async () => {
                        await call('podcastRemove', podcast.url);
                        if (!active()) return;
                        openFeeds.delete(podcast.url);
                        await refresh();
                        describe(libraryMessage, 'Unfollowed ' + podcast.title + '.', 'success');
                    }), controls);
                    if (!podcast.episodes.length) details.append(el('p', 'This feed has no playable audio episodes.', 'rd-audio-note'));
                    const episodes = el('ul', null, 'rd-broadcast-list');
                    for (const episode of podcast.episodes) {
                        const item = el('li', null, 'rd-broadcast-item');
                        item.append(el('strong', episode.title));
                        if (episode.published) {
                            const date = new Date(episode.published);
                            if (Number.isFinite(date.getTime())) item.append(el('small', date.toLocaleDateString()));
                        }
                        const actionsRow = row(item);
                        const episodeMessage = note(item);
                        const listen = button('Play episode', () => action(listen, episodeMessage, 'Getting episode audio…', async () => {
                            if (loadingEpisode) throw new Error('Another episode is loading.');
                            loadingEpisode = true;
                            try {
                                const file = await call('podcastDownload', episode.url);
                                const seconds = await call('podcastPositionGet', episode.url);
                                if (!active()) return;
                                describe(episodeMessage, 'Starting playback…', 'loading');
                                saveEpisodePosition();
                                await watchBroadcastPlayback(file.filePath, () =>
                                    actions.playPaths([file.filePath], 0, {seekTime:seconds, exactSeek:true, forcePlay:true, startAtBeginning:!seconds}));
                                activeEpisode = {url:episode.url,filePath:file.filePath};
                                saveEpisodePosition();
                                if (active()) describe(episodeMessage, seconds ? 'Resumed at ' + practiceTime(seconds) + '.' : 'Playing episode.', 'success');
                            } finally { loadingEpisode = false; }
                        }), actionsRow);
                        listen.setAttribute('aria-label', 'Play ' + episode.title);
                        const save = button('Save audio', () => action(save, episodeMessage, 'Getting episode audio…', async () => {
                            const file = await call('podcastDownload', episode.url);
                            const saved = await api.remoteAudioSave(file.filePath);
                            if (!saved.ok) throw new Error(saved.error);
                            if (active()) describe(episodeMessage, 'Audio saved to your library.', 'success');
                        }), actionsRow);
                        save.setAttribute('aria-label', 'Save audio for ' + episode.title);
                        episodes.append(item);
                    }
                    details.append(episodes);
                    shows.append(details);
                }
            }
            refresh().catch(error => { if (active()) describe(libraryMessage, error.message, 'error'); });
        }
        show(broadcastPage);
    }
    async function accounts(ticket) {
        const [state, discord] = await Promise.all([call('providerStatus'), call('discordGet')]);
        if (!isCurrent(ticket)) return;
        const page = el('div', null, 'rd-audio-page rd-accounts');
        body.append(page);
        function card(title) {
            const section = el('section', null, 'rd-audio-section');
            const connection = el('p', '', 'rd-account-state');
            const feedback = el('p', '', 'rd-audio-note rd-account-feedback');
            feedback.setAttribute('role', 'status');
            section.append(el('h3', title), connection);
            page.append(section);
            return {section, connection, feedback};
        }
        function operation(card, parent, label, work) {
            const trigger = button(label, async () => {
                if (card.busy) return;
                card.busy = true;
                trigger.disabled = true;
                card.feedback.textContent = 'Working…';
                card.feedback.dataset.state = '';
                try {
                    card.feedback.textContent = await work();
                } catch (error) {
                    card.feedback.textContent = error.message;
                    card.feedback.dataset.state = 'error';
                } finally {
                    card.busy = false;
                    trigger.disabled = false;
                    card.refresh?.();
                }
            }, parent);
            return trigger;
        }
        function credential(label, parent) {
            const input = field(label, 'password', '', parent);
            input.autocomplete = 'off';
            return input;
        }

        function switchField(labelText, parent) {
            const wrap = el('div', null, 'rd-field rd-switch-field');
            const label = el('span', labelText);
            const toggle = el('label', null, 'rd-switch');
            const input = document.createElement('input');
            input.type = 'checkbox';
            const slider = el('span', null, 'rd-switch-slider');
            toggle.append(input, slider);
            wrap.append(label, toggle);
            parent.append(wrap);
            return input;
        }

        page.append(el('p', 'Scrobbling sends song tags and listening times to the services you enable.', 'rd-audio-note'));
        let delivery;
        for (const [provider, title] of [['listenbrainz','ListenBrainz'], ['lastfm','Last.fm']]) {
            const panel = card(title);
            const {section, connection, feedback} = panel;
            const lastfm = provider === 'lastfm';
            const token = credential(lastfm ? 'API key' : 'User token', section);
            const secret = lastfm ? credential('API secret', section) : null;
            const enabled = switchField('Submit listens', section);
            const controls = el('div', null, 'rd-row rd-actions-right');
            section.append(controls);
            let approval = false;
            let connect, finish;
            async function reload() {
                Object.assign(state, await call('providerStatus'));
                delivery?.refresh();
            }
            operation(panel, controls, 'Save settings', async () => {
                const value = {provider, enabled:enabled.checked};
                if (lastfm) Object.assign(value, {apiKey:token.value.trim(), apiSecret:secret.value.trim()});
                else value.token = token.value.trim();
                if (value.enabled && !(state[provider].connected || (lastfm ? state[provider].configured ||
                    (value.apiKey && value.apiSecret) : value.token))) {
                    throw new Error(lastfm ? 'Enter the API key and secret first.' : 'Enter a ListenBrainz user token first.');
                }
                await call('providerSave', value);
                if (lastfm && (value.apiKey || value.apiSecret)) approval = false;
                token.value = '';
                if (secret) secret.value = '';
                await reload();
                return 'Settings saved.';
            });
            if (lastfm) {
                connect = operation(panel, controls, 'Open browser approval', async () => {
                    await call('lastfmStart');
                    approval = true;
                    return 'Approve Rhythm Dock in your browser, then finish the connection here.';
                });
                finish = operation(panel, controls, 'Finish connection', async () => {
                    await call('lastfmFinish');
                    approval = false;
                    await reload();
                    return 'Last.fm connected.';
                });
            }
            const disconnect = operation(panel, controls, 'Disconnect', async () => {
                await call('providerDisconnect', provider);
                approval = false;
                await reload();
                return title + ' disconnected.';
            });
            panel.refresh = () => {
                const data = state[provider];
                connection.textContent = (data.connected ? (lastfm ? 'Connected' : 'Token saved') :
                    data.configured ? 'Browser approval required' : 'Disconnected') +
                    (data.enabled ? ' · Submission enabled' : ' · Submission off');
                enabled.checked = data.enabled;
                disconnect.disabled = !(data.connected || data.configured || data.enabled);
                token.placeholder = data.connected || data.configured ? 'Enter to replace' : '';
                if (secret) {
                    secret.placeholder = data.configured ? 'Enter to replace' : '';
                    connect.disabled = !data.configured;
                    finish.disabled = !approval;
                }
            };
            section.append(feedback);
            panel.refresh();
        }

        const presence = card('Discord');
        const clientId = field('Discord application ID', 'text', discord.clientId, presence.section);
        const sharing = switchField('Share song title and artist on Discord', presence.section);
        sharing.checked = discord.enabled;
        const paintDiscord = value => {
            presence.connection.textContent = !value.enabled ? 'Sharing off' :
                value.connected ? 'Connected' : value.error || 'Waiting for Discord desktop';
        };
        paintDiscord(discord);
        const discordActions = el('div', null, 'rd-row rd-actions-right');
        presence.section.append(discordActions);
        operation(presence, discordActions, 'Save Discord preference', async () => {
            await call('discordSave', {enabled:sharing.checked, clientId:clientId.value});
            paintDiscord(await call('discordGet'));
            return 'Discord preference saved.';
        });
        operation(presence, discordActions, 'Refresh status', async () => {
            paintDiscord(await call('discordGet'));
            return 'Status refreshed.';
        });
        presence.section.append(presence.feedback);

        const identification = card('AcoustID');
        const updateAcoustID = configured => {
            identification.connection.textContent = configured ? 'Application key saved' : 'Application key required';
        };
        updateAcoustID(state.acoustid.configured);
        const acoust = credential('Application key', identification.section);
        const acoustActions = el('div', null, 'rd-row rd-actions-right');
        identification.section.append(acoustActions);
        operation(identification, acoustActions, 'Save key', async () => {
            if (!acoust.value.trim()) throw new Error('Enter an AcoustID application key.');
            await call('acoustidSave', acoust.value.trim());
            acoust.value = '';
            updateAcoustID(true);
            return 'AcoustID key saved.';
        });
        operation(identification, acoustActions, 'Choose Chromaprint fpcalc…', async () =>
            await call('fpcalcPick') ? 'Fingerprint tool saved.' : 'Selection cancelled.');
        identification.section.append(identification.feedback);

        delivery = card('Pending listens');
        const deliveryActions = el('div', null, 'rd-row rd-actions-right');
        delivery.section.append(deliveryActions);
        delivery.refresh = () => {
            const pending = state.pending.reduce((total, item) => total + item.pending, 0);
            delivery.connection.textContent = pending ? pending + ' waiting · ' + state.pending.map(item =>
                (item.provider === 'lastfm' ? 'Last.fm' : 'ListenBrainz') + ' ' + item.pending).join(' · ') : 'No pending listens';
        };
        delivery.refresh();
        operation(delivery, deliveryActions, 'Send pending listens', async () => {
            const result = await call('scrobbleFlush');
            state.pending = (await call('providerStatus')).pending;
            return result ? 'Sent ' + result.sent + ' · Failed ' + result.failed : 'Delivery is already running.';
        });
        operation(delivery, deliveryActions, 'Discard pending listens', async () => {
            await call('scrobbleClear');
            state.pending = [];
            return 'Pending listens removed.';
        });
        delivery.section.append(delivery.feedback);

        const discovery = card('Similar artists');
        discovery.connection.textContent = 'Search Last.fm using the current artist.';
        const results = row(discovery.section);
        const discoveryActions = el('div', null, 'rd-row rd-actions-right');
        discovery.section.append(discoveryActions);
        operation(discovery, discoveryActions, 'Find similar artists', async () => {
            results.replaceChildren();
            const found = await call('similarArtists', actions.track()?.artist);
            for (const result of found) button(result.artist, async () => {
                const data = await call('catalog', {rules:{artist:result.artist}, limit:200});
                if (!data.total) throw new Error('This artist is not in your library yet.');
                actions.playPaths(data.rows.map(track => track.filePath));
            }, results);
            return found.length ? found.length + ' similar artists found.' : 'No similar artists found.';
        });
        discovery.section.append(discovery.feedback);
    }
    async function setup(ticket) {
        const [saved, serverUrl, roots, complete] = await Promise.all([
            api.roomSavedHost(), api.getStoreValue('roomServerUrl'), api.libraryRoots(), api.getStoreValue('onboardingComplete'),
        ]);
        if (!isCurrent(ticket)) return;

        const inlineMode = Boolean(mountedHost);
        const page = el('div', null, 'rd-audio-page rd-setup');
        body.append(page);
        let continueButton = null;
        const finish = destination => {
            api.setStoreValue('onboardingComplete', true);
            if (dialog.open) dialog.close();
            if (destination === 'sharing') {
                actions.tab('settings');
                window.settingsNavigation?.show('sharing');
            } else if (!inlineMode) {
                actions.tab('player');
            }
        };
        function operation(trigger, feedback, message, work) {
            return async () => {
                if (trigger.disabled) return;
                trigger.disabled = true;
                feedback.textContent = message;
                delete feedback.dataset.state;
                try { await work(); }
                catch (error) {
                    if (isCurrent(ticket)) {
                        feedback.textContent = error.message;
                        feedback.dataset.state = 'error';
                    }
                } finally { trigger.disabled = false; }
            };
        }

        const music = el('section', null, 'rd-audio-section');
        const musicFeedback = el('p', '', 'rd-audio-note rd-setup-feedback');
        musicFeedback.setAttribute('role', 'status');
        music.append(el('h3', 'Your music'), el('p', 'Choose a folder to add its songs to your library.', 'rd-audio-note'));
        const musicActions = el('div', null, 'rd-row rd-actions-right');
        music.append(musicActions);
        const choose = button('Choose music folder…', () => chooseFolder(), musicActions);
        choose.classList.add('rd-setup-primary');
        const chooseFolder = operation(choose, musicFeedback, 'Choose a folder to scan…', async () => {
            const result = await api.libraryAddRoot();
            if (!isCurrent(ticket)) return;
            if (result?.ok === false) throw new Error(result.error);
            if (!result) {
                musicFeedback.textContent = 'No folder selected.';
                return;
            }
            api.setStoreValue('onboardingComplete', true);
            musicFeedback.textContent = 'Folder added. Find its songs in your library.';
            if (continueButton) continueButton.textContent = 'Done';
            musicFeedback.dataset.state = 'success';
        });
        music.append(musicFeedback);
        page.append(music);

        const sharing = el('details', null, 'rd-audio-section rd-setup-sharing');
        sharing.append(el('summary', 'Listen Together (optional)'));
        const server = field('Sharing server address', 'url', serverUrl || '', sharing);
        server.placeholder = 'https://music.example.com';
        const shareActions = el('div', null, 'rd-row rd-actions-right');
        sharing.append(shareActions);
        const shareFeedback = el('p', '', 'rd-audio-note rd-setup-feedback');
        shareFeedback.setAttribute('role', 'status');
        const check = button('Check & save server', () => checkServer(), shareActions);
        const checkServer = operation(check, shareFeedback, 'Checking the server…', async () => {
            const address = server.value.trim();
            if (!address) throw new Error('Enter your sharing server address.');
            const result = await call('serverCheck', address);
            if (!isCurrent(ticket)) return;
            shareFeedback.textContent = result.message;
            shareFeedback.dataset.state = 'success';
            document.getElementById('room-server').value = address;
        });
        if (!inlineMode) {
            button('Open Sharing', () => finish('sharing'), shareActions);
        }
        if (saved) {
            const resume = button('Resume room ' + saved.code, () => resumeRoom(), shareActions);
            const resumeRoom = operation(resume, shareFeedback, 'Reconnecting to your room…', async () => {
                const result = await api.roomResumeHost();
                if (!result.ok) throw new Error(result.error);
                if (isCurrent(ticket)) finish('sharing');
            });
        }
        if (inlineMode) sharing.open = true;
        sharing.append(shareFeedback);
        page.append(sharing);

        if (!inlineMode) {
            continueButton = button(complete || roots.length ? 'Done' : 'Set up later', () => finish('player'), setupFooter);
        }
    }
    function layoutDescription(preset) {
        const mode = preset.edge?.active ? 'Stick' :
            preset.layout === 'vertical' ? 'Vertical' : preset.viewMode === 'dock' ? 'Dock' : 'Horizontal';
        const size = preset.bounds ? `${preset.bounds.width} × ${preset.bounds.height}` : '';
        return [mode, size, preset.pinned ? 'Always on top' : 'Standard stacking'].filter(Boolean).join(' · ');
    }

    async function layouts(ticket) {
        const page = el('div', null, 'rd-layouts');
        const current = el('section', null, 'rd-layout-section');
        current.append(el('h3', 'Current window'));
        const summary = el('p', 'Checking window layout…', 'rd-layout-summary');
        current.append(summary);

        const form = el('form', null, 'rd-layout-form');
        const name = field('Preset name', 'text', '', form);
        name.required = true;
        name.maxLength = 60;
        const save = el('button', 'Save preset');
        save.type = 'submit';
        save.disabled = true;
        form.append(save);
        current.append(form);

        const saved = el('section', null, 'rd-layout-section');
        saved.append(el('h3', 'Saved presets'));
        const list = el('ul', null, 'rd-layout-list');
        const empty = el('p', 'No saved presets yet.', 'rd-layout-summary');
        saved.append(empty, list);
        page.append(current, saved);
        body.append(page);

        const [snapshot, initialPresets] = await Promise.all([call('layoutCurrent'), call('layoutList')]);
        if (!isCurrent(ticket)) return;
        let presets = initialPresets;
        summary.textContent = layoutDescription(snapshot);
        refreshLayout = async () => {
            try {
                const state = await call('layoutCurrent');
                if (isCurrent(ticket)) summary.textContent = layoutDescription(state);
            } catch (error) {
                if (isCurrent(ticket)) status.textContent = error.message;
            }
        };
        save.disabled = false;

        const updateSaveLabel = () => {
            save.textContent = presets.some(preset => preset.name === name.value.trim()) ? 'Update preset' : 'Save preset';
        };
        name.addEventListener('input', updateSaveLabel);
        const renderPresets = () => {
            empty.hidden = presets.length > 0;
            list.replaceChildren();
            for (const preset of presets) {
                const item = el('li', null, 'rd-layout-preset');
                item.append(el('strong', preset.name), el('small', layoutDescription(preset)));
                const controls = el('div', null, 'rd-layout-actions');
                const apply = button('Apply', async () => {
                    await call('layoutApply', preset.name);
                    if (dialog.open) dialog.close();
                    actions.showAppliedLayout(Boolean(preset.pinned || preset.edge?.active));
                }, controls);
                apply.setAttribute('aria-label', `Apply ${preset.name}`);
                const remove = button('Delete', async () => {
                    const remaining = await call('layoutDelete', preset.name);
                    if (!isCurrent(ticket)) return;
                    presets = remaining;
                    renderPresets();
                    updateSaveLabel();
                    name.focus({preventScroll: true});
                    window.RhythmToasts?.show(`Deleted “${preset.name}”.`, {
                        key: 'layout-toast',
                        tone: 'info',
                    });
                }, controls);
                remove.setAttribute('aria-label', `Delete ${preset.name}`);
                item.append(controls);
                list.append(item);
            }
        };
        form.addEventListener('submit', async event => {
            event.preventDefault();
            if (save.disabled) return;
            const requestedName = name.value.trim();
            save.disabled = true;
            try {
                const updated = await call('layoutSave', requestedName);
                if (!isCurrent(ticket)) return;
                presets = updated;
                summary.textContent = layoutDescription(presets.find(preset => preset.name === requestedName));
                name.value = '';
                updateSaveLabel();
                renderPresets();
                window.RhythmToasts?.show(`Saved “${requestedName}”.`, {
                    key: 'layout-toast',
                    tone: 'success',
                });
                name.focus({preventScroll: true});
            } catch (error) {
                if (isCurrent(ticket)) status.textContent = error.message;
            } finally {
                save.disabled = false;
            }
        });
        renderPresets();
    }
    async function settingsPage(ticket) {
        const [launch, notify, config] = await Promise.all([
            call('loginGet'), api.getStoreValue('trackNotifications'), call('crashConfigGet'),
        ]);
        if (!isCurrent(ticket)) return;
        const page = el('div', null, 'rd-audio-page rd-support');
        body.append(page);
        function card(title, description) {
            const section = el('section', null, 'rd-audio-section');
            const feedback = el('p', '', 'rd-audio-note rd-support-feedback');
            feedback.setAttribute('role', 'status');
            section.append(el('h3', title));
            if (description) section.append(el('p', description, 'rd-audio-note'));
            page.append(section);
            return {section, feedback};
        }
        function operation(panel, parent, label, work) {
            const trigger = button(label, async () => {
                if (panel.busy) return;
                panel.busy = trigger.disabled = true;
                panel.feedback.textContent = 'Working…';
                panel.feedback.dataset.state = '';
                try {
                    panel.feedback.textContent = await work();
                } catch (error) {
                    panel.feedback.textContent = error.message;
                    panel.feedback.dataset.state = 'error';
                } finally {
                    panel.busy = trigger.disabled = false;
                    panel.refresh?.();
                }
            }, parent);
            return trigger;
        }

        function switchField(labelText, parent) {
            const wrap = el('div', null, 'rd-field rd-switch-field');
            const label = el('span', labelText);
            const toggle = el('label', null, 'rd-switch');
            const input = document.createElement('input');
            input.type = 'checkbox';
            const slider = el('span', null, 'rd-switch-slider');
            toggle.append(input, slider);
            wrap.append(label, toggle);
            parent.append(wrap);
            return input;
        }

        const transfer = card('Import & export preferences', 'Move supported app preferences between devices. The file excludes credentials, local paths, and the play queue.');
        const transferActions = el('div', null, 'rd-row rd-actions-right');
        transfer.section.append(transferActions);
        operation(transfer, transferActions, 'Export preferences…', async () =>
            await call('settingsExport') ? 'Preferences exported.' : 'Export cancelled.');
        operation(transfer, transferActions, 'Import preferences…', async () =>
            await call('settingsImport') ? 'Preferences imported. Restart Rhythm Dock to apply all changes.' : 'Import cancelled.');
        transfer.section.append(transfer.feedback);

        const desktop = card('Startup & notifications');
        const login = switchField('Start at login', desktop.section);
        login.checked = launch;
        login.disabled = /Linux/i.test(navigator.platform);
        desktop.section.append(el('p', 'Available in installed Windows and macOS builds.', 'rd-audio-note'));
        login.addEventListener('change', async () => {
            const requested = login.checked;
            login.disabled = true;
            desktop.feedback.dataset.state = '';
            try {
                login.checked = await call('loginSet', requested);
                desktop.feedback.textContent = login.checked ? 'Launch at login enabled.' : 'Launch at login off.';
            } catch (error) {
                login.checked = !requested;
                desktop.feedback.textContent = error.message;
                desktop.feedback.dataset.state = 'error';
            } finally { login.disabled = false; }
        });
        const notifications = switchField('Show track-change notifications', desktop.section);
        notifications.checked = Boolean(notify);
        notifications.addEventListener('change', () => api.setStoreValue('trackNotifications', notifications.checked));
        desktop.section.append(desktop.feedback);

        const diagnostics = card('Local diagnostics', 'Review recent app events or save a diagnostic file.');
        const diagnosticActions = el('div', null, 'rd-row rd-actions-right');
        diagnostics.section.append(diagnosticActions);
        const log = el('pre', '', 'rd-preview rd-support-log');
        log.hidden = true;
        operation(diagnostics, diagnosticActions, 'View recent events', async () => {
            const text = await call('diagnostics');
            log.hidden = !text;
            log.textContent = text;
            return text ? 'Recent events loaded.' : 'No diagnostic events recorded yet.';
        }).setAttribute('aria-controls', 'rd-diagnostic-log');
        log.id = 'rd-diagnostic-log';
        log.tabIndex = 0;
        log.setAttribute('aria-label', 'Recent diagnostic events');
        operation(diagnostics, diagnosticActions, 'Export diagnostics…', async () => {
            const result = await api.diagnosticsExport();
            if (result.cancelled) return 'Diagnostics export cancelled.';
            if (!result.ok) throw new Error(result.error);
            return 'Diagnostics exported.';
        });
        diagnostics.section.append(diagnostics.feedback, log);

        const reporting = card('Crash reporting', 'When enabled, reports send the app version and up to 50 recent diagnostic events to your endpoint.');
        const savedState = el('p', '', 'rd-account-state');
        reporting.section.append(savedState);
        const enabled = switchField('Send crash reports', reporting.section);
        enabled.checked = config.enabled;
        const endpoint = field('Report endpoint', 'url', config.endpoint, reporting.section);
        endpoint.placeholder = 'https://example.com/crash-reports';
        const reportActions = el('div', null, 'rd-row rd-actions-right');
        reporting.section.append(reportActions);
        let saved = config;
        operation(reporting, reportActions, 'Save reporting settings', async () => {
            saved = await call('crashConfigSave', {enabled:enabled.checked, endpoint:endpoint.value});
            endpoint.value = saved.endpoint;
            return saved.enabled ? 'Crash reporting enabled.' : 'Crash reporting off.';
        });
        const test = operation(reporting, reportActions, 'Send test report', async () => {
            if (!await call('crashReportTest')) throw new Error('The saved endpoint did not accept the report.');
            return 'Test report accepted.';
        });
        reporting.refresh = () => {
            savedState.textContent = saved.enabled ? 'Reporting enabled' : 'Reporting off';
            test.disabled = !saved.enabled || endpoint.value.trim() !== saved.endpoint || enabled.checked !== saved.enabled;
        };
        enabled.addEventListener('change', reporting.refresh);
        endpoint.addEventListener('input', reporting.refresh);
        reporting.section.append(reporting.feedback);
        reporting.refresh();
    }
    async function palette(){
        if(actions.isLocked())return;
        if(actions.canOpenSettings && !actions.canOpenSettings())return;
        if(dialog.open)dialog.close();
        actions.tab('settings');
        const scroll=settingsPanel.querySelector('.settings-scroll');
        if(scroll)scroll.scrollTop=0;
        if(window.settingsNavigation)window.settingsNavigation.home();
        else categories.querySelector('button')?.focus({preventScroll:true});
    }
    const visual=el('canvas');visual.id='rd-visual';visual.width=512;visual.height=64;visual.setAttribute('aria-label','Audio visualizer');visual.hidden=true;
    const wave=el('canvas');wave.id='rd-waveform';wave.width=512;wave.height=52;wave.tabIndex=0;wave.setAttribute('role','slider');wave.setAttribute('aria-label','Waveform seek');wave.hidden=true;
    const progress=document.getElementById('progress-bar');progress?.parentElement.append(wave,visual);
    function updateArtAccent(){if(!appearance.artAccent)return;const image=document.getElementById('album-art');
        if(!image?.complete||!image.naturalWidth)return;
        try{const canvas=el('canvas');canvas.width=canvas.height=32;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,32,32);
            const color=window.RhythmArtAccent.color(ctx.getImageData(0,0,32,32).data);if(color)document.documentElement.style.setProperty('--accent',color);
        }catch(_) {}}
    document.getElementById('album-art')?.addEventListener('load',updateArtAccent);
    wave.addEventListener('click',e=>{if(actions.isLocked()||!actions.canControl())return;engine.seek((e.clientX-wave.getBoundingClientRect().left)/wave.clientWidth*engine.duration());});
    wave.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key)||actions.isLocked()||!actions.canControl())return;
        e.preventDefault();engine.seek(Math.max(0,engine.seek()+(e.key==='ArrowLeft'?-5:5)));});
    function drawVisual(canvas,mode,a=engine.analyser){
        const ctx=canvas.getContext('2d');if(!a)return;const w=canvas.width,h=canvas.height;
        const color=getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()||'#1ed760';
        const bytes=new Uint8Array(a.frequencyBinCount);
        if(mode==='spectrogram'){
            const previous=ctx.getImageData(1,0,w-1,h);ctx.putImageData(previous,0,0);a.getByteFrequencyData(bytes);
            for(let y=0;y<h;y++){const value=bytes[Math.floor((h-y-1)/h*bytes.length)];ctx.fillStyle=`hsl(${240-value*.8} 85% ${value/5}%)`;ctx.fillRect(w-1,y,1,1);}return;
        }
        ctx.clearRect(0,0,w,h);ctx.fillStyle=ctx.strokeStyle=color;
        if(mode==='scope'||mode==='vu'){
            a.getByteTimeDomainData(bytes);
            if(mode==='vu'){const rms=Math.sqrt(bytes.reduce((n,v)=>n+((v-128)/128)**2,0)/bytes.length);ctx.fillRect(0,0,Math.min(w,rms*w*2),h);return;}
            ctx.beginPath();for(let i=0;i<bytes.length;i++){const x=i/bytes.length*w,y=bytes[i]/256*h;i?ctx.lineTo(x,y):ctx.moveTo(x,y);}ctx.stroke();
        }else{a.getByteFrequencyData(bytes);for(let i=0;i<64;i++){const value=bytes[Math.floor(i/64*bytes.length)]/255*h;ctx.fillRect(i*w/64,h-value,w/64-2,value);}}
    }
    async function nowPlaying(){
        if(actions.isLocked())return;if(full)return;dialog.close();await actions.exitLyricsFullscreen();await api.setFullscreen(true);
        full=el('section',null,'rd-full');full.setAttribute('role','dialog');full.setAttribute('aria-label','Now Playing');
        const close=button('Exit full screen (Esc)',()=>closeFull(),full),art=el('img'),title=el('h1'),artist=el('p'),line=el('div',null,'rd-current-lyric');art.alt='Album art';
        const canvas=el('canvas');canvas.width=800;canvas.height=100;full.append(art,title,artist,line,canvas);const transport=row(full);
        button('Previous',()=>actions.transport('prev'),transport);button('Play / Pause',()=>actions.transport('play-pause'),transport);button('Next',()=>actions.transport('next'),transport);
        document.body.append(full);close.focus();
        fullTimer=setInterval(()=>{if(document.hidden)return;const track=actions.track();title.textContent=track?.title||'Nothing playing';artist.textContent=track?.artist||'';
            const src=document.getElementById('album-art')?.src;if(src&&art.src!==src)art.src=src;line.textContent=actions.lyric();
            line.dir=/[\u0600-\u06ff]/.test(line.textContent)?'rtl':'auto';drawVisual(canvas,appearance.visualizer==='none'?'spectrum':appearance.visualizer||'spectrum');},80);
    }
    async function closeFull(){clearInterval(fullTimer);full?.remove();full=null;await api.setFullscreen(false);document.getElementById('play-pause-btn')?.focus();}
    const drawTimer=setInterval(()=>{
        if (Date.now() - episodeSaveAt > 5000) saveEpisodePosition();
        if(document.hidden)return;
        refreshVisualization?.();
        refreshPractice?.();
        refreshEditor?.();
        if(!visual.hidden&&engine.isPlaying())drawVisual(visual,appearance.visualizer);
        if(peaks&&!wave.hidden){const ctx=wave.getContext('2d');ctx.clearRect(0,0,512,52);const seek=engine.seek()/engine.duration()*512;
            const color=getComputedStyle(document.documentElement).getPropertyValue('--accent');
            for(let i=0;i<peaks.length;i++){ctx.fillStyle=i<seek?color:'#888';ctx.fillRect(i,26-peaks[i]*25,1,Math.max(1,peaks[i]*50));}
            wave.setAttribute('aria-valuenow',String(Math.round(engine.seek())));wave.setAttribute('aria-valuemax',String(Math.round(engine.duration())));wave.setAttribute('aria-valuemin','0');}
        const track=actions.track();if(!track?.filePath||track.filePath===trackKey)return;
        trackKey=track.filePath;peaks=null;const key=trackKey,ticket=++waveTicket;
        if(appearance.waveform)call('waveform',key).then(r=>{if(ticket===waveTicket){peaks=r.peaks;wave.title='Click to seek; arrow keys move five seconds.';}})
            .catch(error=>{if(ticket===waveTicket)wave.title=error.message;});
        updateArtAccent();
    },80);
    engine.on('statechange', ({state}) => {
        if (state === 'paused' || state === 'ended') saveEpisodePosition();
        if (state === 'playing' || state === 'loading') stopEditorPreview?.();
        if (['ended', 'paused', 'error', 'idle', 'loading'].includes(state) || (state === 'playing' && clickMode === 'count')) {
            stopClick();
        } else {
            refreshPractice?.();
        }
    });
    document.getElementById('eq-enabled')?.addEventListener('change', () => {
        if (!parametric.state.enabled) return;
        parametric.apply({...parametric.state, enabled:false});
        api.setStoreValue('parametricEQ', parametric.state);
    });
    document.addEventListener('keydown',e=>{
        if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();e.stopImmediatePropagation();palette();}
        if(e.key==='Escape'&&full){e.preventDefault();closeFull();}
        if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='b'){e.preventDefault();open('Practice');}
    });
    api.onFullscreenChanged?.(enabled=>{if(!enabled&&full){clearInterval(fullTimer);full.remove();full=null;}});
    const ready=async()=>{
        for(const b of document.querySelectorAll('button[title]'))if(!b.hasAttribute('aria-label'))b.setAttribute('aria-label',b.title);
        applyAppearance(await call('appearanceGet'));
        const saved = await api.getStoreValue('parametricEQ');
        if (saved) {
            parametric.apply(saved);
            actions.renderEqualizer();
        }
        if(!await api.getStoreValue('onboardingComplete')&&!(await api.libraryRoots()).length&&!actions.track())open('Setup');
    };
    const observer=new MutationObserver(()=>{if(document.documentElement.dataset.appReady==='true'){observer.disconnect();ready().catch(()=>{});}});
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-app-ready']});
    if(document.documentElement.dataset.appReady==='true'){observer.disconnect();ready().catch(()=>{});}
    window.addEventListener('beforeunload',()=>{saveEpisodePosition();clearInterval(drawTimer);clearInterval(fullTimer);stopClick();observer.disconnect();});
    return {open,mount,unmount,palette,parametric,call,selected,nowPlaying,playRadio,saveEpisodePosition,stopPracticeClick:stopClick,
        stopEditorPreview: () => stopEditorPreview?.()};
}
