'use strict';

function readGeneratedManuscriptFolder(directory, { fs, path }) {
    const files = fs.readdirSync(directory).filter((name) => name === 'contents.md'
        || /^\d{2}_.*\.(png|jpe?g|webp|avif)$/i.test(name));
    if (!files.includes('contents.md')) throw new Error('생성된 쇼핑 원고를 찾을 수 없습니다.');
    return files.map((name) => ({
        name, relativePath: `쇼핑 원고/${name}`,
        ...(name === 'contents.md'
            ? { textContent: fs.readFileSync(path.join(directory, name), 'utf8') }
            : { base64Data: fs.readFileSync(path.join(directory, name)).toString('base64') })
    }));
}

module.exports = { readGeneratedManuscriptFolder };
