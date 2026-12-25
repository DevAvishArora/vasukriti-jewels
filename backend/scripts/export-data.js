// Export all data from current MongoDB database
const mongoose = require('mongoose');

// Your CURRENT MongoDB URI (avisharorastudent3@gmail.com account)
const OLD_MONGODB_URI = process.env.OLD_MONGODB_URI;
if (!OLD_MONGODB_URI) {
  console.error('❌ Set OLD_MONGODB_URI in the environment first.');
  process.exit(1);
}

const collections = [
  'products',
  'categories',
  'reviews',
  'herosections',
  'staticcontents',
  'pagecontents',
  'coupons',
  'settings',
  'faqs',
  'whychooseuses',
  'promotionalbars'
];
// users, orders and contacts are customer personal data: never written to files.

// Sections an older Settings page used for credentials (src/utils/settingsSecrets.js): never exported
const { REMOVED_SETTINGS_SECTIONS } = require('../src/utils/settingsSecrets');
const SETTINGS_SECRET_FIELDS = Object.fromEntries(REMOVED_SETTINGS_SECTIONS.map((path) => [path, 0]));

async function exportData() {
  try {
    console.log('🔌 Connecting to MongoDB...');
    await mongoose.connect(OLD_MONGODB_URI);
    console.log('✅ Connected to MongoDB');

    const fs = require('fs');
    const path = require('path');
    
    // Create exports directory
    const exportDir = path.join(__dirname, '../data-export');
    if (!fs.existsSync(exportDir)) {
      fs.mkdirSync(exportDir, { recursive: true, mode: 0o700 });
    }
    fs.chmodSync(exportDir, 0o700);

    console.log('\n📦 Exporting data...\n');

    for (const collectionName of collections) {
      try {
        const collection = mongoose.connection.collection(collectionName);
        // Never write payment or email secrets to a file: re-enter them per environment
        const projection = collectionName === 'settings' ? SETTINGS_SECRET_FIELDS : {};
        const data = await collection.find({}, { projection }).toArray();
        
        const filename = path.join(exportDir, `${collectionName}.json`);
        fs.writeFileSync(filename, JSON.stringify(data, null, 2), { mode: 0o600 });
        fs.chmodSync(filename, 0o600);
        
        console.log(`✅ ${collectionName}: ${data.length} documents exported`);
      } catch (error) {
        console.log(`⚠️  ${collectionName}: Collection not found or empty`);
      }
    }

    console.log('\n✅ Export complete! Data saved in backend/data-export/');
    console.log('\n📋 Summary:');
    
    // Show summary
    const files = fs.readdirSync(exportDir);
    files.forEach(file => {
      const filePath = path.join(exportDir, file);
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      console.log(`   ${file}: ${data.length} documents`);
    });

    await mongoose.connection.close();
    process.exit(0);
  } catch (error) {
    console.error('❌ Error exporting data:', error);
    process.exit(1);
  }
}

exportData();
