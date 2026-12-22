const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

// Between the splash and React's first frame Android paints the activity's window
// background; the Light AppCompat theme makes that a white flash on a dark app.
const COLOR = '#090b13';

module.exports = function withDarkWindow(config) {
  return withAndroidStyles(config, (cfg) => {
    cfg.modResults = AndroidConfig.Styles.assignStylesValue(cfg.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: 'android:windowBackground',
      value: COLOR,
    });
    return cfg;
  });
};
