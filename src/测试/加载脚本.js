'use strict';

const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const {randomUUID} = require('node:crypto');

function loadScripts(files, globals = {}) {
  const context = vm.createContext({crypto:{randomUUID}, ...globals});
  for (const file of files) {
    const filename = join(__dirname, '..', file + '.js');
    vm.runInContext(readFileSync(filename,'utf8'), context, {filename});
  }
  return context;
}

module.exports=loadScripts;
