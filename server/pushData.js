const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const cloudinary = require("cloudinary");
const jwt = require("jsonwebtoken");
const JWT_SECRETE = "Con-Jamaat";
const path = require("path");
const fs = require("fs");
require("dotenv").config(); // load .env variables

const { app } = require("electron");

function stripHouseholdMetadata(document) {
  for (const key of ["updatedAt", "createdAt", "__v", "fcmToken", "otp", "otpExpires", "_legacyExpectedUpdatedAt"]) {
    delete document[key];
  }
}

// const AddOrUpdateFamily = async (data) => {
//   try {
//     console.log(data, "data");

//     // Check MongoDB connection
//     if (mongoose.connection.readyState !== 1) {
//       return { success: false, message: "Database connection is not ready" };
//     }

//     console.log("Validating _id, kariya_id, and mohalla_id...");

//     // ✅ STEP 1: Save the original _id for update check
//     const originalId = data._id;
//     let objectId = null;
//     let isUpdate = false;

//     // ✅ STEP 2: Check if this is an update or insert
//     // An update is ONLY when we have a valid ObjectId that EXISTS in MongoDB
//     if (originalId && mongoose.isValidObjectId(originalId)) {
//       objectId = new mongoose.Types.ObjectId(originalId);
//       console.log("Valid _id format:", originalId);
//     } else if (originalId) {
//       return { success: false, message: "Invalid _id format provided" };
//     }

//     // ✅ STEP 3: Validate and convert kariya_id
//     if (data.kariya_id && mongoose.isValidObjectId(data.kariya_id)) {
//       console.log("Valid kariya_id:", data.kariya_id);
//       data.kariya_id = new mongoose.Types.ObjectId(data.kariya_id);
//     } else if (data.kariya_id) {
//       return { success: false, message: "Invalid kariya_id provided" };
//     }

//     // ✅ STEP 4: Validate and convert mohalla_id
//     if (data.mohalla_id && mongoose.isValidObjectId(data.mohalla_id)) {
//       console.log("Valid mohalla_id:", data.mohalla_id);
//       data.mohalla_id = new mongoose.Types.ObjectId(data.mohalla_id);
//     } else if (data.mohalla_id) {
//       return { success: false, message: "Invalid mohalla_id provided" };
//     }

//     // ✅ STEP 5: Validate members and assign ObjectIds
//     if (data.members && Array.isArray(data.members)) {
//       data.members = data.members.map((member) => {
//         const memberId =
//           member._id && mongoose.isValidObjectId(member._id)
//             ? new mongoose.Types.ObjectId(member._id)
//             : new mongoose.Types.ObjectId();

//         return {
//           ...member,
//           _id: memberId,
//         };
//       });
//     }

//     // ✅ STEP 6: Access MongoDB collection
//     const collection = mongoose.connection.collection("users");

//     // ✅ STEP 7: Check if document actually exists in MongoDB
//     if (objectId) {
//       console.log("Checking if document exists with _id:", objectId);

//       const existingDocument = await collection.findOne({
//         _id: objectId,
//       });

//       if (existingDocument) {
//         console.log("✅ Found existing document, proceeding with UPDATE");
//         isUpdate = true;
//       } else {
//         console.log(
//           "⚠️ Document NOT found in MongoDB with _id:",
//           objectId.toString()
//         );
//         console.log("This appears to be a NEW insert, not an update");
//         isUpdate = false;
//         objectId = null; // Reset for insert
//       }
//     }

//     // ✅ STEP 8: Handle UPDATE
//     if (isUpdate && objectId) {
//       console.log("UPDATING document with _id:", objectId);

//       // Create update data WITHOUT _id
//       const updateData = { ...data };
//       delete updateData._id;

//       console.log("Update data keys:", Object.keys(updateData));

//       // Update document
//       const result = await collection.findOneAndUpdate(
//         { _id: objectId },
//         { $set: updateData },
//         { returnDocument: "after" }
//       );

//       console.log("✅ Update successful");

//       if (result && result.value) {
//         return {
//           success: true,
//           message: "Updated successfully",
//           updatedData: result.value,
//           updatedId: result.value._id.toString(),
//         };
//       } else {
//         return {
//           success: true,
//           message: "Updated successfully",
//           updatedData: result,
//           updatedId: objectId.toString(),
//         };
//       }
//     }
//     // ✅ STEP 9: Handle INSERT
//     else {
//       console.log("INSERTING new document");

//       // Remove _id if it exists (let MongoDB generate a new one)
//       const insertData = { ...data };
//       delete insertData._id;

//       console.log("Insert data keys:", Object.keys(insertData));

//       const result = await collection.insertOne(insertData);

//       if (result && result.insertedId) {
//         console.log("✅ Insert successful with _id:", result.insertedId);

//         // Fetch the newly inserted document
//         const newDocument = await collection.findOne({
//           _id: result.insertedId,
//         });

//         if (newDocument) {
//           return {
//             success: true,
//             message: "Inserted successfully",
//             updatedData: newDocument,
//             insertedId: result.insertedId.toString(),
//           };
//         } else {
//           return {
//             success: true,
//             message: "Inserted successfully",
//             insertedId: result.insertedId.toString(),
//           };
//         }
//       } else {
//         console.error("❌ Insert failed");
//         return {
//           success: false,
//           message: "Failed to insert document",
//         };
//       }
//     }
//   } catch (error) {
//     console.error("❌ Error in AddOrUpdateFamily:", error);
//     return {
//       success: false,
//       message: error.message,
//       error: error.toString(),
//     };
//   }
// };

const AddOrUpdateFamily = async (data) => {
  try {
    // console.log(data, "data");

    // Check MongoDB connection
    if (mongoose.connection.readyState !== 1) {
      return { success: false, message: "Database connection is not ready" };
    }

    // Validate and convert IDs
    console.log("Validating _id, kariya_id, and mohalla_id...");

    // Validate and convert kariya_id
    if (data.kariya_id && mongoose.isValidObjectId(data.kariya_id)) {
      // console.log("Valid kariya_id:", data.kariya_id);
      data.kariya_id = new mongoose.Types.ObjectId(data.kariya_id);
    } else if (data.kariya_id) {
      return { success: false, message: "Invalid kariya_id provided" };
    }

    // Validate and convert mohalla_id
    if (data.mohalla_id && mongoose.isValidObjectId(data.mohalla_id)) {
      // console.log("Valid mohalla_id:", data.mohalla_id);
      data.mohalla_id = new mongoose.Types.ObjectId(data.mohalla_id);
    } else if (data.mohalla_id) {
      return { success: false, message: "Invalid mohalla_id provided" };
    }

    // Validate _id if it's being used for update
    let objectId = null;
    if (data._id && mongoose.isValidObjectId(data._id)) {
      // console.log("Valid _id:", data._id);
      objectId = new mongoose.Types.ObjectId(data._id);
    } else if (data._id) {
      return { success: false, message: "Invalid _id provided" };
    }

    // Validate members and assign ObjectIds
    if (data.members && Array.isArray(data.members)) {
      data.members = data.members.map((member) => {
        const memberId =
          member._id && mongoose.isValidObjectId(member._id)
            ? new mongoose.Types.ObjectId(member._id)
            : new mongoose.Types.ObjectId();
        return {
          ...member,
          _id: memberId,
        };
      });
    }

    // Access MongoDB collection
    const collection = mongoose.connection.collection("users");

    // If _id exists, update the document
    if (objectId) {
      console.log("Attempting to update with _id:", objectId);

      // First check if document exists
      const existingDocument = await collection.findOne({
        _id: objectId,
      });

      if (!existingDocument) {
        console.error("Document not found with _id:", objectId);
        return {
          success: false,
          message: "No document found with the given _id",
          _id: objectId.toString(),
        };
      }

      // ✅ Create a copy of data WITHOUT _id for updating
      const updateData = { ...data };
      delete updateData._id; // Remove _id from update
      stripHouseholdMetadata(updateData);
      updateData.updatedAt = new Date();

      // console.log("Update data (without _id):", updateData);

      // ✅ FIX: Use correct options syntax
      const result = await collection.findOneAndUpdate(
        { _id: objectId },
        { $set: updateData },
        {
          returnDocument: "after", // ✅ This is the correct property name
          new: true, // ✅ Also add this for compatibility
        }
      );

      // console.log("FindOneAndUpdate result:", result);

      // ✅ Check result.value OR result (depending on driver version)
      const updatedDoc = result?.value || result;

      if (updatedDoc) {
        // console.log("Document updated successfully:", updatedDoc._id);
        return {
          success: true,
          message: "Updated successfully",
          result: updatedDoc,
          updatedId: updatedDoc._id.toString(),
        };
      } else {
        console.error("Update failed - no document returned");
        console.error("Full result object:", result);
        return {
          success: false,
          message: "Failed to update document",
          result: result,
        };
      }
    } else {
      // If no _id is provided, insert a new document
      console.log("Inserting new document");

      const insertData = { ...data };
      delete insertData._id;
      stripHouseholdMetadata(insertData);
      insertData.createdAt = insertData.updatedAt = new Date();

      const result = await collection.insertOne(insertData);

      if (result.insertedId) {
        // Fetch the newly inserted document
        const newDocument = await collection.findOne({
          _id: result.insertedId,
        });

        // console.log(
        //   "Document inserted successfully with _id:",
        //   result.insertedId
        // );
        return {
          success: true,
          message: "Inserted successfully",
          result: newDocument,
          insertedId: result.insertedId.toString(),
        };
      } else {
        return {
          success: false,
          message: "Failed to insert document",
        };
      }
    }
  } catch (error) {
    console.error("Error in AddOrUpdateFamily:", error);
    return {
      success: false,
      message: error.message,
      error: error.toString(),
      data: data?._id,
    };
  }
};

// const AddOrUpdateFamily = async (data) => {
//   try {
//     console.log(data, "data");

//     // Check MongoDB connection
//     if (mongoose.connection.readyState !== 1) {
//       return { success: false, message: "Database connection is not ready" };
//     }
//     // Validate and convert IDs
//     console.log("Validating _id, kariya_id, and mohalla_id...");
//     // Validate and convert kariya_id
//     if (data.kariya_id && mongoose.isValidObjectId(data.kariya_id)) {
//       console.log("Valid kariya_id:", data.kariya_id);
//       data.kariya_id = new mongoose.Types.ObjectId(data.kariya_id);
//     } else if (data.kariya_id) {
//       return { success: false, message: "Invalid kariya_id provided" };
//     }
//     // Validate and convert mohalla_id
//     if (data.mohalla_id && mongoose.isValidObjectId(data.mohalla_id)) {
//       console.log("Valid mohalla_id:", data.mohalla_id);
//       data.mohalla_id = new mongoose.Types.ObjectId(data.mohalla_id);
//     } else if (data.mohalla_id) {
//       return { success: false, message: "Invalid mohalla_id provided" };
//     }
//     // Validate _id if it's being used for update
//     if (data._id && mongoose.isValidObjectId(data._id)) {
//       console.log("Valid _id:", data._id);
//       data._id = new mongoose.Types.ObjectId(data._id); // Only convert if _id is valid
//     } else if (data._id) {
//       return { success: false, message: "Invalid _id provided" };
//     }
//     // Validate members and assign ObjectIds
//     if (data.members && Array.isArray(data.members)) {
//       data.members = data.members.map((member) => {
//         // Check if the member._id exists and is a valid ObjectId
//         const memberId =
//           member._id && mongoose.isValidObjectId(member._id)
//             ? new mongoose.Types.ObjectId(member._id) // Use existing valid ObjectId
//             : new mongoose.Types.ObjectId(); // Create a new ObjectId if invalid
//         return {
//           ...member,
//           _id: memberId, // Assign the validated or newly created ObjectId
//         };
//       });
//     }
//     // Access MongoDB collection
//     const collection = mongoose.connection.collection("users");
//     // If _id exists, find the document first to ensure it's there before update
//     if (data._id) {
//       const existingDocument = await collection.findOne({
//         _id: new mongoose.Types.ObjectId(data?._id),
//       });
//       // Debug: Check what is returned from the find query
//       if (!existingDocument) {
//         return {
//           success: false,
//           message: "No document found with the given _id",
//         };
//       }
//       // Proceed to update the existing document
//       const result = await collection.findOneAndUpdate(
//         { _id: new mongoose.Types.ObjectId(data?._id) },
//         { $set: data }
//       );

//       if (result) {
//         return {
//           success: true,
//           message: "Updated successfully",
//           result: result, // Return updated document
//         };
//       } else {
//         return {
//           success: false,
//           message: "No document found with the given _id after update",
//         };
//       }
//     } else {
//       // If no _id is provided, insert a new document
//       const result = await collection.insertOne(data);
//       return { success: true, result, message: "Inserted successfully" };
//     }
//   } catch (error) {
//     return { success: false, message: error.message, data: data?._id };
//   }
// };

// const SyncLocalDataToDatabase = async () => {
//   try {
//     // Define the file path for the local JSON file
//     const filePath = path.join(app.getPath("desktop"), "local-insert.json");
//     // Check if the local file exists
//     if (fs.existsSync(filePath)) {
//       const fileContent = fs.readFileSync(filePath, "utf-8");
//       const localData = JSON.parse(fileContent); // Parse the local data

//       // Check if there is data to sync
//       if (localData) {
//         // Adjust the local data before insertion
//         const data = localData;
//         // Convert `kariya_id` and `mohalla_id` to ObjectId for MongoDB
//         if (data.kariya_id) {
//           data.kariya_id = new mongoose.Types.ObjectId(data.kariya_id);
//         }
//         if (data.mohalla_id) {
//           data.mohalla_id = new mongoose.Types.ObjectId(data.mohalla_id);
//         }
//         // Assign ObjectId to each member if they don't have an `_id`
//         if (data.members && Array.isArray(data.members)) {
//           data.members = data.members.map((member) => ({
//             ...member,
//             _id: member._id
//               ? new mongoose.Types.ObjectId(member._id)
//               : new mongoose.Types.ObjectId(),
//           }));
//         }
//         // Insert the family data into the MongoDB collection
//         const collection = mongoose.connection.collection("users");
//         const result = await collection.insertMany(data); // Using insertOne for a single document
//         // After data is successfully uploaded, delete the local file
//         await fs.unlinkSync(filePath); // Delete the local file
//         // Return success after data is uploaded to the database
//         return {
//           success: true,
//           message: "Data synced to the database successfully.",
//           result,
//         };
//       } else {
//         return {
//           success: true,
//           message: "No data found in the local file to sync.",
//         };
//       }
//     } else {
//       return { success: true, message: "Local data file does not exist." };
//     }
//   } catch (error) {
//     console.error("Error syncing local data:", error);
//     return { success: false, message: error.message };
//   }
// };

// Cloudinary configuration
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const { updateAdmin } = require("./getData");
const { createLegacyQueueSync } = require("./legacyQueueSync");

const comparable = value => {
  if (value?.toHexString) return value.toHexString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(comparable);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(key => [key, comparable(value[key])]));
  return value;
};

let synchronizeLegacyQueue;
const SyncLocalDataToDatabase = async () => {
  if (!synchronizeLegacyQueue) synchronizeLegacyQueue = createLegacyQueueSync({
    userDataDir: app.getPath("userData"),
    cleanupDirectories: [path.join(app.getPath("userData"), "Local_Images"), path.join(app.getPath("desktop"), "Local_Images"), path.join(__dirname, "..", "Local_Image")],
    makeId: () => new mongoose.Types.ObjectId().toString(),
    updateAdmin,
    upload: value => cloudinary.uploader.upload(value, { folder: "family-docs" }),
    saveRecord: async row => {
      if (mongoose.connection.readyState !== 1) return { success: false, message: "Database connection is not ready. The household remains queued." };
      if (!mongoose.isValidObjectId(row._id)) return { success: false, message: "The queued household identifier is invalid." };
      const document = JSON.parse(JSON.stringify(row));
      const isEdit = Object.hasOwn(document, "_legacyExpectedUpdatedAt");
      const expected = document._legacyExpectedUpdatedAt;
      stripHouseholdMetadata(document);
      for (const key of ["_id", "kariya_id", "mohalla_id", "member_id"]) {
        if (document[key]) {
          if (!mongoose.isValidObjectId(document[key])) return { success: false, message: `The queued ${key} is invalid.` };
          document[key] = new mongoose.Types.ObjectId(document[key]);
        }
      }
      for (const member of document.members || []) {
        if (!mongoose.isValidObjectId(member._id)) return { success: false, message: "A queued family member identifier is invalid." };
        member._id = new mongoose.Types.ObjectId(member._id);
      }
      const collection = mongoose.connection.collection("users");
      const { _id, ...fields } = document;
      const matches = current => current && Object.keys(fields).every(key =>
        JSON.stringify(comparable(current[key])) === JSON.stringify(comparable(fields[key])));
      if (isEdit && (!expected || !Number.isFinite(new Date(expected).getTime()))) {
        return { success: false, message: "This edit has no saved server version. Its local draft was kept for review." };
      }
      const now = new Date();
      const result = isEdit
        ? await collection.updateOne({ _id, updatedAt: { $in: [new Date(expected), expected] } }, { $set: { ...fields, updatedAt: now } })
        : await collection.updateOne({ _id }, { $setOnInsert: { ...fields, createdAt: now, updatedAt: now } }, { upsert: true });
      if (!result.acknowledged) return { success: false, message: "The household save was not acknowledged." };
      if (result.modifiedCount || result.upsertedCount || matches(await collection.findOne({ _id }))) return { success: true };
      return { success: false, message: "This household changed or was removed on the server. Its local draft was kept for review." };
    },
  });
  return synchronizeLegacyQueue();
};

module.exports = {
  AddOrUpdateFamily,
  SyncLocalDataToDatabase,
};
