'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const core=require('../src/shared/i18n-core'),catalogs=core.catalogs;
for(const locale of core.supported){assert.deepEqual(Object.keys(catalogs[locale]).sort(),Object.keys(catalogs.en).sort());
    for(const [key,value] of Object.entries(catalogs[locale])){assert.ok(value,`${locale}: ${key}`);assert.deepEqual([...value.matchAll(/\{\d+\}/g)].map(m=>m[0]).sort(),[...key.matchAll(/\{\d+\}/g)].map(m=>m[0]).sort());}}
for(const locale of ['fa','fr','ar']){core.setLocale(locale);assert.notEqual(core.t('Settings'),'Settings');assert.ok(core.t('Delete {0}',{0:'Song <b> & آواز'}).includes('Song <b> & آواز'));}
assert.equal(core.setLocale('xx'),'en');assert.equal(core.t('unrecognized metadata'),'unrecognized metadata');
const context={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/shared/interface-catalogs.js'),'utf8'),context);
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/shared/i18n-core.js'),'utf8'),context);context.window.RhythmI18n.setLocale('fa');assert.equal(context.window.i18nText('Settings'),catalogs.fa.Settings);
assert.equal(require('../src/main/services/settings-transfer').validate({interfaceLanguage:'fr'}).interfaceLanguage,'fr');
console.log('Four complete catalogs, placeholder preservation, safe metadata interpolation, browser/Node parity and language settings passed.');
