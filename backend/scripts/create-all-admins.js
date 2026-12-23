// Create admin users in all 3 MongoDB environments
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

// Credentials come from the environment, never from this file:
//   PROD_MONGODB_URI, STAGING_MONGODB_URI, DEV_MONGODB_URI,
//   PROD_ADMIN_PASSWORD, STAGING_ADMIN_PASSWORD, DEV_ADMIN_PASSWORD (one per environment)
const databases = [
  {
    name: 'Production',
    uri: process.env.PROD_MONGODB_URI,
    email: 'admin@vasukritijewels.com',
    password: process.env.PROD_ADMIN_PASSWORD
  },
  {
    name: 'Staging',
    uri: process.env.STAGING_MONGODB_URI,
    email: 'admin@vasukritijewels.com',
    password: process.env.STAGING_ADMIN_PASSWORD
  },
  {
    name: 'Development',
    uri: process.env.DEV_MONGODB_URI,
    email: 'admin@vasukritijewels.com',
    password: process.env.DEV_ADMIN_PASSWORD
  }
];

async function createAdminInDatabase(db) {
  if (!db.uri || !db.password) {
    console.log(`⏭️  Skipping ${db.name}: its MONGODB_URI or ADMIN_PASSWORD is not set`);
    return;
  }
  if (db.password.length < 12) {
    console.log(`⏭️  Skipping ${db.name}: its admin password must be at least 12 characters`);
    return;
  }
  try {
    console.log(`\n🔍 Processing ${db.name} Environment...`);
    await mongoose.connect(db.uri);
    console.log(`✅ Connected to ${db.name}`);

    const User = mongoose.connection.collection('users');

    // Hash password
    const hashedPassword = await bcrypt.hash(db.password, 10);

    // Check if admin exists
    const existingAdmin = await User.findOne({ email: db.email });

    if (existingAdmin) {
      console.log(`   👤 Admin exists. Updating...`);
      
      await User.updateOne(
        { email: db.email },
        {
          $set: {
            password: hashedPassword,
            role: 'admin',
            isActive: true,
            isVerified: true,
            fullName: 'Admin',
            updatedAt: new Date()
          }
        }
      );
      
      console.log(`   ✅ Admin updated in ${db.name}`);
    } else {
      console.log(`   👤 Creating new admin...`);
      
      await User.insertOne({
        fullName: 'Admin',
        email: db.email,
        password: hashedPassword,
        phone: '6375300236',
        role: 'admin',
        isActive: true,
        isVerified: true,
        wishlist: [],
        addresses: [],
        createdAt: new Date(),
        updatedAt: new Date()
      });
      
      console.log(`   ✅ Admin created in ${db.name}`);
    }

    console.log(`   📧 Email: ${db.email}`);
    console.log('   🔑 Password: (the password you set for this environment)');

    await mongoose.connection.close();
  } catch (error) {
    console.error(`   ❌ Error in ${db.name}:`, error.message);
  }
}

async function createAllAdmins() {
  console.log('🚀 Creating Admin Users in All Environments');
  console.log('='.repeat(50));

  for (const db of databases) {
    await createAdminInDatabase(db);
  }

  console.log('\n' + '='.repeat(50));
  console.log('✅ All admin users created/updated!\n');
  console.log('📋 Admin Credentials (same for all environments):');
  console.log('   Email: admin@vasukritijewels.com');
  console.log('   Password: (the PROD_/STAGING_/DEV_ADMIN_PASSWORD you set)');
  console.log('\n⚠️  Change password after first login!\n');
}

createAllAdmins();
