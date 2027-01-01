// A suite never inherits the supervisor's mark of the run that runs it, and the runs it starts ask nothing to keep the
// computer awake: a suite about that turns it on for its own user folder.
delete process.env.WORKKIT_SUPERVISED;
process.env.WORKKIT_AWAKE = 'off';
module.exports = require('workkit-core/test');
