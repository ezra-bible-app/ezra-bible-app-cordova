const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

module.exports = function (context) {
    const plugin = context.opts.plugin;
    if (!plugin || plugin.id !== '@red-mobile/nodejs-mobile-cordova' ||
        plugin.platform !== 'ios') {
        return;
    }

    const directory = path.join(context.opts.projectRoot, 'plugins', plugin.id, 'libs', 'ios', 'nodemobile');
    const archive = path.join(directory, 'NodeMobile.xcframework.tar.zip');
    if (!fs.existsSync(archive)) {
        return;
    }

    const header = Buffer.alloc(4);
    const archiveFile = fs.openSync(archive, 'r');
    let bytesRead;
    try {
        bytesRead = fs.readSync(archiveFile, header, 0, header.length, 0);
    } finally {
        fs.closeSync(archiveFile);
    }
    if (bytesRead >= 2 && header[0] === 0x1f && header[1] === 0x8b) {
        return;
    }
    if (bytesRead !== 4 || !header.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
        throw new Error(`Unsupported NodeMobile archive format: ${archive}`);
    }

    const framework = path.join(directory, 'NodeMobile.xcframework');
    if (fs.existsSync(framework)) {
        throw new Error(`Cannot extract ${archive}: ${framework} already exists`);
    }

    const temporaryDirectory = fs.mkdtempSync(path.join(directory, '.nodemobile-unpack-'));
    try {
        const tarPath = path.join(temporaryDirectory, 'NodeMobile.xcframework.tar');
        const tarFile = fs.openSync(tarPath, 'w');
        try {
            execFileSync('unzip', ['-p', archive, 'NodeMobile.xcframework.tar'], {
                stdio: ['ignore', tarFile, 'inherit']
            });
        } finally {
            fs.closeSync(tarFile);
        }
        execFileSync('tar', ['-xf', tarPath, '-C', temporaryDirectory], { stdio: 'inherit' });
        const extracted = path.join(temporaryDirectory, 'NodeMobile.xcframework');
        if (!fs.statSync(extracted).isDirectory()) {
            throw new Error(`Expected a framework directory in ${archive}`);
        }
        fs.renameSync(extracted, framework);
        fs.unlinkSync(archive);
    } finally {
        fs.rmSync(temporaryDirectory, { recursive: true, force: true });
    }
};
