const store = require('./utils/store.js');

App({
  globalData: {},
  onLaunch() {
    store.load();
  }
});
