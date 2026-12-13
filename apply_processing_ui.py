"""Non-destructive targeted UI insertion into the USER'S CURRENT files.
Run from the PROJECT ROOT `bach`, with `python apply_processing_ui.py`.
Backups are created, and no original file is overwritten if an expected marker is missing.
"""
from pathlib import Path

base=Path(__file__).resolve().parent
src=base/'frontend'/'src'
if not (src/'App.jsx').is_file() or not (src/'PublicConsumer.jsx').is_file() or not (src/'BlockchainExplorer.jsx').is_file():
    raise SystemExit('Expected bach/frontend/src/App.jsx, PublicConsumer.jsx, BlockchainExplorer.jsx. Put this script in bach and retry.')

changes={}
def edit(name, edits):
    file=src/name
    content=file.read_text(encoding='utf-8')
    original=content
    for needle, replacement in edits:
        if replacement in content:
            continue
        if content.count(needle)!=1:
            raise SystemExit(f'Cannot safely update {name}. Expected marker exactly once: {needle[:120]!r}. No files were changed.')
        content=content.replace(needle,replacement,1)
    if content!=original: changes[file]=(original,content)

edit('App.jsx',[
    ("import BlockchainExplorer from './BlockchainExplorer'", "import BlockchainExplorer from './BlockchainExplorer'\nimport ProcessingStage from './ProcessingStage'"),
    ("    transfers: ['Supply chain transfers', 'Move food between authorised wallets.'],", "    transfers: ['Supply chain transfers', 'Move food between authorised wallets.'],\n    processing: ['Processing facility', 'Verified processing records on Sepolia.'],"),
    ("    { id: 'transfers', title: 'Transfers', glyph: '⇄' },", "    { id: 'transfers', title: 'Transfers', glyph: '⇄' },\n    { id: 'processing', title: 'Processing', glyph: '▤' },"),
    ("            {activeView === 'batches' && (", "            {activeView === 'processing' && <ProcessingStage />}\n\n            {activeView === 'batches' && ("),
])
edit('PublicConsumer.jsx',[
    ("import BatchQRCode from './BatchQRCode'", "import BatchQRCode from './BatchQRCode'\nimport ProcessingStatus from './ProcessingStatus'"),
    ("          <BatchMetadataView batchId={record.id} />", "          <ProcessingStatus batchId={record.id} />\n          <BatchMetadataView batchId={record.id} />"),
])
edit('BlockchainExplorer.jsx',[
    ("import { getBatchEvents } from './verifiedBatchEvents'", "import { getBatchEvents } from './verifiedBatchEvents'\nimport ProcessingStatus from './ProcessingStatus'"),
    ("          <h3 className=\"explorer-journey-heading\">Recorded stages and actions</h3>", "          <ProcessingStatus batchId={batchHistory.id} />\n          <h3 className=\"explorer-journey-heading\">Recorded stages and actions</h3>"),
])
for file,(old,new) in changes.items():
    backup=file.with_name(file.name+'.before-processing.bak')
    if backup.exists():
        raise SystemExit(f'Backup already exists: {backup}. No files changed. Move it somewhere safe first.')
for file,(old,new) in changes.items():
    file.with_name(file.name+'.before-processing.bak').write_text(old,encoding='utf-8')
    file.write_text(new,encoding='utf-8')
print('Updated:', ', '.join(f.name for f in changes) or 'nothing (already applied)')
print('Original files backed up next to changed files with .before-processing.bak suffix.')
