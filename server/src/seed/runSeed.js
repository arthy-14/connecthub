import { seedConnectHubDemoData } from './demoSeeder.js';

seedConnectHubDemoData()
  .then((summary) => {
    console.log('ConnectHub Demo Seed Result:', JSON.stringify(summary, null, 2));
    process.exit(0);
  })
  .catch((err) => {
    console.error('Demo seed failed:', err.message);
    process.exit(1);
  });
