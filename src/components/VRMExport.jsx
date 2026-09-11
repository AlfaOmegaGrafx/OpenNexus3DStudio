import React, { useState, useEffect, useRef } from 'react';
import { useScene } from '../context/SceneContext';
import { VRMExporter } from '../library/VRMExporter';

/** Verbose VRM thumbnail / GLTF probe logs — off by default. Add ?vrmExportDebug=1 (or localStorage vrmExportDebug=1). */
function vrmExportDbgEnabled() {
  if (typeof window === 'undefined') return false;
  try {
    if (new URLSearchParams(window.location.search).get('vrmExportDebug') === '1') return true;
    return window.localStorage?.getItem('vrmExportDebug') === '1';
  } catch {
    return false;
  }
}
function vrmExportDbg(...args) {
  if (vrmExportDbgEnabled()) vrmExportDbg(...args);
}

/** True when source is safe to pass to createImageBitmap (non-empty, decoded, not closed). */
function isCreateImageBitmapSourceReady(source) {
  if (!source) return false;
  try {
    if (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) {
      return source.width > 0 && source.height > 0;
    }
    if (typeof HTMLCanvasElement !== "undefined" && source instanceof HTMLCanvasElement) {
      return source.width > 0 && source.height > 0;
    }
    if (typeof OffscreenCanvas !== "undefined" && source instanceof OffscreenCanvas) {
      return source.width > 0 && source.height > 0;
    }
    if (typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement) {
      return Boolean(source.complete && source.naturalWidth > 0 && source.naturalHeight > 0);
    }
    if (typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement) {
      return source.readyState >= 2 && source.videoWidth > 0 && source.videoHeight > 0;
    }
    if (typeof Blob !== "undefined" && source instanceof Blob) {
      return source.size > 0;
    }
    if (typeof ImageData !== "undefined" && source instanceof ImageData) {
      return source.width > 0 && source.height > 0;
    }
    if (typeof source.width === "number" && typeof source.height === "number") {
      return source.width > 0 && source.height > 0;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Never throws InvalidStateError to callers - returns null and skips screenshot.
 * Guard every createImageBitmap call site in this file through this helper.
 */
async function safeCreateImageBitmap(source, label = "screenshot") {
  if (!isCreateImageBitmapSourceReady(source)) {
    console.warn(`⚠️ createImageBitmap skipped (${label}): source not ready/usable`);
    return null;
  }
  try {
    const bitmap = await createImageBitmap(source);
    if (!bitmap || !(bitmap.width > 0 && bitmap.height > 0)) {
      console.warn(`⚠️ createImageBitmap produced empty/closed bitmap (${label}), skipping`);
      try { bitmap?.close?.(); } catch { /* ignore */ }
      return null;
    }
    return bitmap;
  } catch (err) {
    console.warn(`⚠️ createImageBitmap failed (${label}), skipping screenshot:`, err?.message || err);
    return null;
  }
}


const VRMExport = () => {
  const [isExporting, setIsExporting] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isImagesExpanded, setIsImagesExpanded] = useState(false);
  const [vrmMetadata, setVrmMetadata] = useState(null);
  const cardHeaderRef = useRef(null);
  const [exportOptions, setExportOptions] = useState({
    filename: 'opennexus3dstudio_export.vrm',
    vrmVersion: '0.0',
    title: 'OpenNexus3DStudio Export',
    author: 'OpenNexus3DStudio',
    version: '1.0.0',
    allowedUserName: 'Everyone',
    commercialUssageName: 'Allow',
    optimize: true,
    includeExpressions: true,
    includeHumanoidBones: true,
    shaderType: 'standard' // 'standard' or 'toon' - standard supports ORM textures, toon does not
  });

  const { currentModel, sceneManager, characterManager } = useScene();
  const [vrmExporter] = useState(() => new VRMExporter());

  // Extract VRM metadata when a VRM model is loaded
  useEffect(() => {
    vrmExportDbg('🔍 VRMExport useEffect triggered - START');
    vrmExportDbg('🔍 useEffect dependencies:', { sceneManager, currentVRM: sceneManager?.currentVRM });
    vrmExportDbg('🔍 sceneManager:', sceneManager);
    vrmExportDbg('🔍 sceneManager.currentVRM:', sceneManager?.currentVRM);
    vrmExportDbg('🔍 sceneManager.currentVRM.meta:', sceneManager?.currentVRM?.meta);
    vrmExportDbg('🔍 sceneManager.currentVRM.userData:', sceneManager?.currentVRM?.userData);
    vrmExportDbg('🔍 sceneManager.currentVRM.userData.gltf:', sceneManager?.currentVRM?.userData?.gltf);
    
    if (sceneManager && sceneManager.currentVRM && sceneManager.currentVRM.meta) {
      // Create an async function to handle the metadata extraction
      const extractMetadataAsync = async () => {
        const vrmMeta = sceneManager.currentVRM.meta;
      vrmExportDbg('📋 VRM Metadata found:', vrmMeta);
      vrmExportDbg('🔍 VRM Object structure:', sceneManager.currentVRM);
      vrmExportDbg('🔍 VRM Scene:', sceneManager.currentVRM.scene);
      vrmExportDbg('🔍 Avatar thumbnail field:', vrmMeta.thumbnail);
      vrmExportDbg('🔍 All VRM Meta fields:', Object.keys(vrmMeta));
      vrmExportDbg('🔍 VRM Meta values:', Object.values(vrmMeta));
      vrmExportDbg('🔍 VRM Meta entries:', Object.entries(vrmMeta));
      vrmExportDbg('🔍 VRM userData:', sceneManager.currentVRM.userData);
      vrmExportDbg('🔍 VRM scene userData:', sceneManager.currentVRM.scene?.userData);
      vrmExportDbg('🔍 VRM scene children:', sceneManager.currentVRM.scene?.children?.length);
      vrmExportDbg('🔍 VRM scene traverse check for images...');
      
      // Extract VRM metadata
      const extractedMetadata = {
        title: vrmMeta.title || 'Untitled',
        version: vrmMeta.version || '1.0.0',
        author: vrmMeta.author || 'Unknown',
        contactInformation: vrmMeta.contactInformation || '',
        reference: vrmMeta.reference || '',
        texture: vrmMeta.texture || -1,
        allowedUserName: vrmMeta.allowedUserName || 'Everyone',
        violentUssageName: vrmMeta.violentUssageName || 'Disallow',
        sexualUssageName: vrmMeta.sexualUssageName || 'Disallow',
        commercialUssageName: vrmMeta.commercialUssageName || 'Allow',
        otherPermissionUrl: vrmMeta.otherPermissionUrl || '',
        licenseUrl: vrmMeta.licenseUrl || '',
        otherLicenseUrl: vrmMeta.otherLicenseUrl || '',
        metaVersion: vrmMeta.metaVersion || '0',
        thumbnail: null // Will be set below if found
      };

      // Debug VRM metadata
      vrmExportDbg(`🔍 Full VRM metadata:`, vrmMeta);
      vrmExportDbg(`🔍 VRM metadata keys:`, Object.keys(vrmMeta));
      vrmExportDbg(`🔍 VRM texture index: ${vrmMeta.texture}`);
      vrmExportDbg(`🔍 VRM texture type: ${typeof vrmMeta.texture}`);
      vrmExportDbg(`🔍 VRM texture value: ${vrmMeta.texture}`);
      
      // Check if VRM metadata has any image-related properties
      for (const key of Object.keys(vrmMeta)) {
        if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail')) {
          vrmExportDbg(`🔍 VRM metadata ${key}:`, vrmMeta[key]);
        }
      }
      
      if (vrmMeta.texture !== undefined && vrmMeta.texture !== -1) {
        vrmExportDbg(`🔍 VRM has texture index: ${vrmMeta.texture}`);
        
        // Get the GLTF data from the VRM - try multiple ways
        let gltf = sceneManager.currentVRM.userData?.gltf;
        if (!gltf) {
          gltf = sceneManager.currentVRM.gltf;
        }
        if (!gltf) {
          gltf = sceneManager.currentVRM.scene?.userData?.gltf;
        }
        
        vrmExportDbg(`🔍 GLTF data:`, gltf);
        vrmExportDbg(`🔍 GLTF structure:`, Object.keys(gltf || {}));
        vrmExportDbg(`🔍 GLTF images:`, gltf?.images);
        vrmExportDbg(`🔍 GLTF images length:`, gltf?.images?.length);
        vrmExportDbg(`🔍 GLTF textures:`, gltf?.textures);
        vrmExportDbg(`🔍 GLTF textures length:`, gltf?.textures?.length);
        vrmExportDbg(`🔍 VRM userData structure:`, sceneManager.currentVRM.userData);
        vrmExportDbg(`🔍 VRM userData keys:`, Object.keys(sceneManager.currentVRM.userData || {}));
        vrmExportDbg(`🔍 VRM userData.gltf type:`, typeof sceneManager.currentVRM.userData?.gltf);
        vrmExportDbg(`🔍 VRM userData.gltf exists:`, !!sceneManager.currentVRM.userData?.gltf);
        vrmExportDbg(`🔍 VRM.gltf exists:`, !!sceneManager.currentVRM.gltf);
        vrmExportDbg(`🔍 VRM scene userData.gltf exists:`, !!sceneManager.currentVRM.scene?.userData?.gltf);
        
        // Try different ways to access the thumbnail image
        let thumbnailImage = null;
        
        // Method 1: Direct access via gltf.images
        if (gltf && gltf.images && gltf.images[vrmMeta.texture]) {
          thumbnailImage = gltf.images[vrmMeta.texture];
          vrmExportDbg(`🔍 Method 1 - Found thumbnail image at index ${vrmMeta.texture}:`, thumbnailImage);
        }
        
        // Method 2: Access via textures array
        if (!thumbnailImage && gltf && gltf.textures && gltf.textures[vrmMeta.texture]) {
          const texture = gltf.textures[vrmMeta.texture];
          vrmExportDbg(`🔍 Method 2 - Found texture at index ${vrmMeta.texture}:`, texture);
          if (texture.source !== undefined && gltf.images && gltf.images[texture.source]) {
            thumbnailImage = gltf.images[texture.source];
            vrmExportDbg(`🔍 Method 2 - Found image via texture.source:`, thumbnailImage);
          }
        }
        
        // Method 3: Check if images are stored differently
        if (!thumbnailImage && gltf) {
          vrmExportDbg(`🔍 Method 3 - Exploring GLTF structure for images...`);
          vrmExportDbg(`🔍 GLTF keys:`, Object.keys(gltf));
          
          // Check for different possible image storage locations
          const possibleImageKeys = ['images', 'Images', 'image', 'Image', 'textures', 'Textures'];
          for (const key of possibleImageKeys) {
            if (gltf[key]) {
              vrmExportDbg(`🔍 Found ${key} in GLTF:`, gltf[key]);
              if (Array.isArray(gltf[key]) && gltf[key][vrmMeta.texture]) {
                thumbnailImage = gltf[key][vrmMeta.texture];
                vrmExportDbg(`🔍 Method 3 - Found thumbnail via ${key}[${vrmMeta.texture}]:`, thumbnailImage);
                break;
              }
            }
          }
        }
        
        // Method 4: Check if the VRM object itself has the image data
        if (!thumbnailImage && sceneManager.currentVRM) {
          vrmExportDbg(`🔍 Method 4 - Checking VRM object for image data...`);
          vrmExportDbg(`🔍 VRM object:`, sceneManager.currentVRM);
          vrmExportDbg(`🔍 VRM object keys:`, Object.keys(sceneManager.currentVRM));
          vrmExportDbg(`🔍 VRM userData:`, sceneManager.currentVRM.userData);
          vrmExportDbg(`🔍 VRM userData keys:`, Object.keys(sceneManager.currentVRM.userData || {}));
          
          // Check if VRM has any image-related properties
          for (const key of Object.keys(sceneManager.currentVRM.userData || {})) {
            if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail')) {
              vrmExportDbg(`🔍 VRM userData ${key}:`, sceneManager.currentVRM.userData[key]);
            }
          }
        }
        
        // Method 5: Check if the VRM metadata itself contains the image
        if (!thumbnailImage && vrmMeta) {
          vrmExportDbg(`🔍 Method 5 - Checking VRM metadata for image data...`);
          vrmExportDbg(`🔍 VRM metadata full structure:`, vrmMeta);
          
          // Check if VRM metadata has any image-related properties
          for (const key of Object.keys(vrmMeta)) {
            if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail')) {
              vrmExportDbg(`🔍 VRM metadata ${key}:`, vrmMeta[key]);
              if (vrmMeta[key] && typeof vrmMeta[key] === 'object') {
                vrmExportDbg(`🔍 VRM metadata ${key} structure:`, Object.keys(vrmMeta[key]));
              }
            }
          }
        }
        
        // Method 6: Check if the VRM object has any image data in its properties
        if (!thumbnailImage && sceneManager.currentVRM) {
          vrmExportDbg(`🔍 Method 6 - Checking VRM object properties for image data...`);
          
          // Check if VRM has any image-related properties
          for (const key of Object.keys(sceneManager.currentVRM)) {
            if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail')) {
              vrmExportDbg(`🔍 VRM object ${key}:`, sceneManager.currentVRM[key]);
              if (sceneManager.currentVRM[key] && typeof sceneManager.currentVRM[key] === 'object') {
                vrmExportDbg(`🔍 VRM object ${key} structure:`, Object.keys(sceneManager.currentVRM[key]));
              }
            }
          }
        }
        
        // Method 7: Check if the VRM object has any image data in its scene or children
        if (!thumbnailImage && sceneManager.currentVRM && sceneManager.currentVRM.scene) {
          vrmExportDbg(`🔍 Method 7 - Checking VRM scene for image data...`);
          vrmExportDbg(`🔍 VRM scene:`, sceneManager.currentVRM.scene);
          vrmExportDbg(`🔍 VRM scene children:`, sceneManager.currentVRM.scene.children);
          
          // Check if VRM scene has any image-related properties
          for (const key of Object.keys(sceneManager.currentVRM.scene)) {
            if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail')) {
              vrmExportDbg(`🔍 VRM scene ${key}:`, sceneManager.currentVRM.scene[key]);
              if (sceneManager.currentVRM.scene[key] && typeof sceneManager.currentVRM.scene[key] === 'object') {
                vrmExportDbg(`🔍 VRM scene ${key} structure:`, Object.keys(sceneManager.currentVRM.scene[key]));
              }
            }
          }
        }
        
          // Method 8: Check if the VRM object has any image data in its materials
          if (!thumbnailImage && sceneManager.currentVRM && sceneManager.currentVRM.scene) {
            vrmExportDbg(`🔍 Method 8 - Checking VRM materials for image data...`);
            
            // Traverse the scene to find materials
            sceneManager.currentVRM.scene.traverse((child) => {
              if (child.material) {
                vrmExportDbg(`🔍 Found material:`, child.material);
                vrmExportDbg(`🔍 Material keys:`, Object.keys(child.material));
                
                // Check if material has any image-related properties
                for (const key of Object.keys(child.material)) {
                  if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail')) {
                    vrmExportDbg(`🔍 Material ${key}:`, child.material[key]);
                    if (child.material[key] && typeof child.material[key] === 'object') {
                      vrmExportDbg(`🔍 Material ${key} structure:`, Object.keys(child.material[key]));
                    }
                  }
                }
              }
            });
          }
          
          // Method 9: Try to extract thumbnail from VRM metadata directly
          if (!thumbnailImage && vrmMeta && vrmMeta.texture !== undefined && vrmMeta.texture !== -1) {
            vrmExportDbg(`🔍 Method 9 - Trying to extract thumbnail from VRM metadata directly...`);
            vrmExportDbg(`🔍 VRM metadata texture index: ${vrmMeta.texture}`);
            
            // Check if VRM has any image data in its properties
            if (sceneManager.currentVRM) {
              vrmExportDbg(`🔍 VRM object keys:`, Object.keys(sceneManager.currentVRM));
              
              // Check if VRM has any image-related properties
              for (const key of Object.keys(sceneManager.currentVRM)) {
                if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail')) {
                  vrmExportDbg(`🔍 VRM ${key}:`, sceneManager.currentVRM[key]);
                  if (sceneManager.currentVRM[key] && typeof sceneManager.currentVRM[key] === 'object') {
                    vrmExportDbg(`🔍 VRM ${key} structure:`, Object.keys(sceneManager.currentVRM[key]));
                    
                    // Check if this property contains an array of images
                    if (Array.isArray(sceneManager.currentVRM[key]) && sceneManager.currentVRM[key][vrmMeta.texture]) {
                      thumbnailImage = sceneManager.currentVRM[key][vrmMeta.texture];
                      vrmExportDbg(`🔍 Method 9 - Found thumbnail via VRM ${key}[${vrmMeta.texture}]:`, thumbnailImage);
                      break;
                    }
                  }
                }
              }
            }
          }
          
          // Method 10: Check if the VRM has any embedded image data
          if (!thumbnailImage && sceneManager.currentVRM) {
            vrmExportDbg(`🔍 Method 10 - Checking for embedded image data in VRM...`);
            
            // Check if VRM has any buffer or data properties that might contain images
            for (const key of Object.keys(sceneManager.currentVRM)) {
              if (key.toLowerCase().includes('buffer') || key.toLowerCase().includes('data') || key.toLowerCase().includes('binary')) {
                vrmExportDbg(`🔍 VRM ${key}:`, sceneManager.currentVRM[key]);
                if (sceneManager.currentVRM[key] && typeof sceneManager.currentVRM[key] === 'object') {
                  vrmExportDbg(`🔍 VRM ${key} structure:`, Object.keys(sceneManager.currentVRM[key]));
                }
              }
            }
          }
          
          // Method 11: Try to extract thumbnail from VRM metadata directly using the texture index
          if (!thumbnailImage && vrmMeta && vrmMeta.texture !== undefined && vrmMeta.texture !== -1) {
            vrmExportDbg(`🔍 Method 11 - Trying to extract thumbnail from VRM metadata using texture index...`);
            vrmExportDbg(`🔍 VRM metadata texture index: ${vrmMeta.texture}`);
            
            // Check if VRM has any image data in its properties
            if (sceneManager.currentVRM) {
              vrmExportDbg(`🔍 VRM object keys:`, Object.keys(sceneManager.currentVRM));
              
              // Check if VRM has any image-related properties
              for (const key of Object.keys(sceneManager.currentVRM)) {
                if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail')) {
                  vrmExportDbg(`🔍 VRM ${key}:`, sceneManager.currentVRM[key]);
                  if (sceneManager.currentVRM[key] && typeof sceneManager.currentVRM[key] === 'object') {
                    vrmExportDbg(`🔍 VRM ${key} structure:`, Object.keys(sceneManager.currentVRM[key]));
                    
                    // Check if this property contains an array of images
                    if (Array.isArray(sceneManager.currentVRM[key]) && sceneManager.currentVRM[key][vrmMeta.texture]) {
                      thumbnailImage = sceneManager.currentVRM[key][vrmMeta.texture];
                      vrmExportDbg(`🔍 Method 11 - Found thumbnail via VRM ${key}[${vrmMeta.texture}]:`, thumbnailImage);
                      break;
                    }
                  }
                }
              }
            }
          }
          
          // Method 12: Try to extract thumbnail from VRM scene materials
          if (!thumbnailImage && sceneManager.currentVRM && sceneManager.currentVRM.scene) {
            vrmExportDbg(`🔍 Method 12 - Checking VRM scene materials for thumbnail...`);
            
            // Look for materials that might contain the thumbnail
            sceneManager.currentVRM.scene.traverse((child) => {
              if (child.isMesh && child.material) {
                vrmExportDbg(`🔍 Found material:`, child.material);
                vrmExportDbg(`🔍 Material keys:`, Object.keys(child.material));
                
                // Check if material has any image-related properties
                for (const key of Object.keys(child.material)) {
                  if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail')) {
                    vrmExportDbg(`🔍 Material ${key}:`, child.material[key]);
                    if (child.material[key] && typeof child.material[key] === 'object') {
                      vrmExportDbg(`🔍 Material ${key} structure:`, Object.keys(child.material[key]));
                      
                      // Check if this might be the thumbnail
                      if (child.material[key].image && child.material[key].image instanceof ImageBitmap) {
                        thumbnailImage = child.material[key];
                        vrmExportDbg(`🔍 Method 12 - Found thumbnail in material ${key}:`, thumbnailImage);
                        return;
                      }
                    }
                  }
                }
              }
            });
          }
        
        if (thumbnailImage) {
          vrmExportDbg(`🔍 Thumbnail image structure:`, Object.keys(thumbnailImage));
          vrmExportDbg(`🔍 Thumbnail image.image:`, thumbnailImage.image);
          vrmExportDbg(`🔍 Thumbnail image.uri:`, thumbnailImage.uri);
          
          // Handle different image types
          if (thumbnailImage.image) {
            vrmExportDbg(`🔍 Thumbnail image type:`, typeof thumbnailImage.image);
            vrmExportDbg(`🔍 Thumbnail image instanceof ImageBitmap:`, thumbnailImage.image instanceof ImageBitmap);
            vrmExportDbg(`🔍 Thumbnail image instanceof Image:`, thumbnailImage.image instanceof Image);
            vrmExportDbg(`🔍 Thumbnail image.src:`, thumbnailImage.image.src);
            
            if (thumbnailImage.image instanceof ImageBitmap) {
              // ImageBitmap - convert to data URL
              try {
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                canvas.width = thumbnailImage.image.width;
                canvas.height = thumbnailImage.image.height;
                ctx.drawImage(thumbnailImage.image, 0, 0);
                extractedMetadata.thumbnail = canvas.toDataURL();
                vrmExportDbg(`🔍 Converted VRM thumbnail ImageBitmap to data URL`);
              } catch (error) {
                vrmExportDbg(`❌ Failed to convert VRM thumbnail ImageBitmap:`, error);
              }
            } else if (thumbnailImage.image.src) {
              // Regular Image object
              extractedMetadata.thumbnail = thumbnailImage.image.src;
              vrmExportDbg(`🔍 Set VRM thumbnail from image src:`, thumbnailImage.image.src);
            } else if (thumbnailImage.image instanceof Image) {
              // Image object
              extractedMetadata.thumbnail = thumbnailImage.image.src;
              vrmExportDbg(`🔍 Set VRM thumbnail from Image object:`, thumbnailImage.image.src);
            }
          } else if (thumbnailImage.uri) {
            // URI-based image
            extractedMetadata.thumbnail = thumbnailImage.uri;
            vrmExportDbg(`🔍 Set VRM thumbnail from URI:`, thumbnailImage.uri);
          }
        } else {
          vrmExportDbg(`❌ No GLTF data or image at index ${vrmMeta.texture}`);
          vrmExportDbg(`❌ GLTF exists:`, !!gltf);
          vrmExportDbg(`❌ GLTF images exists:`, !!gltf?.images);
          vrmExportDbg(`❌ Image at index exists:`, !!gltf?.images?.[vrmMeta.texture]);
        }
      } else {
        vrmExportDbg(`🔍 VRM texture index is undefined or -1, trying other methods...`);
      }

      // Try to extract VRM thumbnail from metadata fields as fallback
      if (!extractedMetadata.thumbnail) {
        vrmExportDbg(`🔍 Method 13 - Checking VRM metadata fields for thumbnail...`);
        const thumbnailFields = ['thumbnail', 'preview', 'image', 'screenshot', 'thumbnailImage'];
        for (const field of thumbnailFields) {
          if (vrmMeta[field]) {
            vrmExportDbg(`🔍 Found VRM thumbnail in field '${field}':`, vrmMeta[field]);
            vrmExportDbg(`🔍 Thumbnail type:`, typeof vrmMeta[field]);
            vrmExportDbg(`🔍 Thumbnail length:`, vrmMeta[field]?.length);
            
            // Handle different thumbnail types
            if (typeof vrmMeta[field] === 'string') {
              // String URL or data URL
              extractedMetadata.thumbnail = vrmMeta[field];
              vrmExportDbg(`🔍 Set thumbnail from string field '${field}':`, vrmMeta[field]);
              break;
            } else if (vrmMeta[field] instanceof ImageBitmap) {
              // ImageBitmap - convert to data URL
              try {
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                canvas.width = vrmMeta[field].width;
                canvas.height = vrmMeta[field].height;
                ctx.drawImage(vrmMeta[field], 0, 0);
                extractedMetadata.thumbnail = canvas.toDataURL();
                vrmExportDbg(`🔍 Converted ImageBitmap thumbnail from field '${field}' to data URL`);
                break;
              } catch (error) {
                vrmExportDbg(`❌ Failed to convert ImageBitmap thumbnail from field '${field}':`, error);
              }
            } else if (vrmMeta[field] instanceof Image) {
              // Image object
              extractedMetadata.thumbnail = vrmMeta[field].src;
              vrmExportDbg(`🔍 Set thumbnail from Image field '${field}':`, vrmMeta[field].src);
              break;
            }
          }
        }
      }
      
      // Method 14: Check if VRM has any embedded image data in its properties
      if (!extractedMetadata.thumbnail && sceneManager.currentVRM) {
        vrmExportDbg(`🔍 Method 14 - Checking VRM object for embedded image data...`);
        vrmExportDbg(`🔍 VRM object keys:`, Object.keys(sceneManager.currentVRM));
        
        // Check if VRM has any image-related properties
        for (const key of Object.keys(sceneManager.currentVRM)) {
          if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail') || key.toLowerCase().includes('preview')) {
            vrmExportDbg(`🔍 VRM ${key}:`, sceneManager.currentVRM[key]);
            if (sceneManager.currentVRM[key] && typeof sceneManager.currentVRM[key] === 'object') {
              vrmExportDbg(`🔍 VRM ${key} structure:`, Object.keys(sceneManager.currentVRM[key]));
              
              // Check if this property contains an image
              if (sceneManager.currentVRM[key].image && sceneManager.currentVRM[key].image instanceof ImageBitmap) {
                try {
                  const canvas = document.createElement('canvas');
                  const ctx = canvas.getContext('2d');
                  canvas.width = sceneManager.currentVRM[key].image.width;
                  canvas.height = sceneManager.currentVRM[key].image.height;
                  ctx.drawImage(sceneManager.currentVRM[key].image, 0, 0);
                  extractedMetadata.thumbnail = canvas.toDataURL();
                  vrmExportDbg(`🔍 Method 14 - Found thumbnail in VRM ${key} and converted to data URL`);
                  break;
                } catch (error) {
                  vrmExportDbg(`❌ Failed to convert thumbnail from VRM ${key}:`, error);
                }
              }
            }
          }
        }
      }
      
      // Method 15: Check if VRM has any image data in its userData
      if (!extractedMetadata.thumbnail && sceneManager.currentVRM && sceneManager.currentVRM.userData) {
        vrmExportDbg(`🔍 Method 15 - Checking VRM userData for image data...`);
        vrmExportDbg(`🔍 VRM userData keys:`, Object.keys(sceneManager.currentVRM.userData));
        
        // Check if VRM userData has any image-related properties
        for (const key of Object.keys(sceneManager.currentVRM.userData)) {
          if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail') || key.toLowerCase().includes('preview')) {
            vrmExportDbg(`🔍 VRM userData ${key}:`, sceneManager.currentVRM.userData[key]);
            if (sceneManager.currentVRM.userData[key] && typeof sceneManager.currentVRM.userData[key] === 'object') {
              vrmExportDbg(`🔍 VRM userData ${key} structure:`, Object.keys(sceneManager.currentVRM.userData[key]));
              
              // Check if this property contains an image
              if (sceneManager.currentVRM.userData[key].image && sceneManager.currentVRM.userData[key].image instanceof ImageBitmap) {
                try {
                  const canvas = document.createElement('canvas');
                  const ctx = canvas.getContext('2d');
                  canvas.width = sceneManager.currentVRM.userData[key].image.width;
                  canvas.height = sceneManager.currentVRM.userData[key].image.height;
                  ctx.drawImage(sceneManager.currentVRM.userData[key].image, 0, 0);
                  extractedMetadata.thumbnail = canvas.toDataURL();
                  vrmExportDbg(`🔍 Method 15 - Found thumbnail in VRM userData ${key} and converted to data URL`);
                  break;
                } catch (error) {
                  vrmExportDbg(`❌ Failed to convert thumbnail from VRM userData ${key}:`, error);
                }
              }
            }
          }
        }
      }
      
      // Method 16: Check if VRM has any image data in its scene userData
      if (!extractedMetadata.thumbnail && sceneManager.currentVRM && sceneManager.currentVRM.scene && sceneManager.currentVRM.scene.userData) {
        vrmExportDbg(`🔍 Method 16 - Checking VRM scene userData for image data...`);
        vrmExportDbg(`🔍 VRM scene userData keys:`, Object.keys(sceneManager.currentVRM.scene.userData));
        
        // Check if VRM scene userData has any image-related properties
        for (const key of Object.keys(sceneManager.currentVRM.scene.userData)) {
          if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail') || key.toLowerCase().includes('preview')) {
            vrmExportDbg(`🔍 VRM scene userData ${key}:`, sceneManager.currentVRM.scene.userData[key]);
            if (sceneManager.currentVRM.scene.userData[key] && typeof sceneManager.currentVRM.scene.userData[key] === 'object') {
              vrmExportDbg(`🔍 VRM scene userData ${key} structure:`, Object.keys(sceneManager.currentVRM.scene.userData[key]));
              
              // Check if this property contains an image
              if (sceneManager.currentVRM.scene.userData[key].image && sceneManager.currentVRM.scene.userData[key].image instanceof ImageBitmap) {
                try {
                  const canvas = document.createElement('canvas');
                  const ctx = canvas.getContext('2d');
                  canvas.width = sceneManager.currentVRM.scene.userData[key].image.width;
                  canvas.height = sceneManager.currentVRM.scene.userData[key].image.height;
                  ctx.drawImage(sceneManager.currentVRM.scene.userData[key].image, 0, 0);
                  extractedMetadata.thumbnail = canvas.toDataURL();
                  vrmExportDbg(`🔍 Method 16 - Found thumbnail in VRM scene userData ${key} and converted to data URL`);
                  break;
                } catch (error) {
                  vrmExportDbg(`❌ Failed to convert thumbnail from VRM scene userData ${key}:`, error);
                }
              }
            }
          }
        }
      }
      
      // Method 17: Check if GLTF has any image data in its parser or other properties
      if (!extractedMetadata.thumbnail && sceneManager.currentVRM && sceneManager.currentVRM.userData && sceneManager.currentVRM.userData.gltf) {
        const gltf = sceneManager.currentVRM.userData.gltf;
        vrmExportDbg(`🔍 Method 17 - Checking GLTF parser and other properties for image data...`);
        vrmExportDbg(`🔍 GLTF parser:`, gltf.parser);
        vrmExportDbg(`🔍 GLTF parser keys:`, Object.keys(gltf.parser || {}));
        
        // Check if GLTF parser has any image-related properties
        if (gltf.parser) {
          for (const key of Object.keys(gltf.parser)) {
            if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail') || key.toLowerCase().includes('preview')) {
              vrmExportDbg(`🔍 GLTF parser ${key}:`, gltf.parser[key]);
              if (gltf.parser[key] && typeof gltf.parser[key] === 'object') {
                vrmExportDbg(`🔍 GLTF parser ${key} structure:`, Object.keys(gltf.parser[key]));
                
                // Check if this property contains an image
                if (gltf.parser[key].image && gltf.parser[key].image instanceof ImageBitmap) {
                  try {
                    const canvas = document.createElement('canvas');
                    const ctx = canvas.getContext('2d');
                    canvas.width = gltf.parser[key].image.width;
                    canvas.height = gltf.parser[key].image.height;
                    ctx.drawImage(gltf.parser[key].image, 0, 0);
                    extractedMetadata.thumbnail = canvas.toDataURL();
                    vrmExportDbg(`🔍 Method 17 - Found thumbnail in GLTF parser ${key} and converted to data URL`);
                    break;
                  } catch (error) {
                    vrmExportDbg(`❌ Failed to convert thumbnail from GLTF parser ${key}:`, error);
                  }
                }
              }
            }
          }
        }
        
        // Check if GLTF has any other image-related properties
        for (const key of Object.keys(gltf)) {
          if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail') || key.toLowerCase().includes('preview')) {
            vrmExportDbg(`🔍 GLTF ${key}:`, gltf[key]);
            if (gltf[key] && typeof gltf[key] === 'object') {
              vrmExportDbg(`🔍 GLTF ${key} structure:`, Object.keys(gltf[key]));
              
              // Check if this property contains an image
              if (gltf[key].image && gltf[key].image instanceof ImageBitmap) {
                try {
                  const canvas = document.createElement('canvas');
                  const ctx = canvas.getContext('2d');
                  canvas.width = gltf[key].image.width;
                  canvas.height = gltf[key].image.height;
                  ctx.drawImage(gltf[key].image, 0, 0);
                  extractedMetadata.thumbnail = canvas.toDataURL();
                  vrmExportDbg(`🔍 Method 17 - Found thumbnail in GLTF ${key} and converted to data URL`);
                  break;
                } catch (error) {
                  vrmExportDbg(`❌ Failed to convert thumbnail from GLTF ${key}:`, error);
                }
              }
            }
          }
        }
      }
      
      // Method 18: Check for base64-encoded image data in VRM metadata
      if (!extractedMetadata.thumbnail && vrmMeta) {
        vrmExportDbg(`🔍 Method 18 - Checking for base64-encoded image data in VRM metadata...`);
        
        // Check all metadata fields for potential base64 image data
        for (const [key, value] of Object.entries(vrmMeta)) {
          if (value && typeof value === 'string') {
            // Check if this looks like base64 image data
            if (value.startsWith('data:image/') || value.startsWith('iVBORw0KGgo') || value.startsWith('/9j/')) {
              vrmExportDbg(`🔍 Method 18 - Found potential base64 image in field '${key}':`, value.substring(0, 100) + '...');
              extractedMetadata.thumbnail = value;
              vrmExportDbg(`🔍 Method 18 - Set thumbnail from base64 field '${key}'`);
              break;
            }
          }
        }
      }
      
      // Method 19: Check for any hidden or nested image data in VRM structure
      if (!extractedMetadata.thumbnail && sceneManager.currentVRM) {
        vrmExportDbg(`🔍 Method 19 - Deep search for any image data in VRM structure...`);
        
        // Recursively search through the VRM object for any image data
        function searchForImages(obj, path = '') {
          if (!obj || typeof obj !== 'object') return;
          
          for (const [key, value] of Object.entries(obj)) {
            const currentPath = path ? `${path}.${key}` : key;
            
            // Check if this is an image-related property
            if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail') || key.toLowerCase().includes('preview') || key.toLowerCase().includes('screenshot')) {
              vrmExportDbg(`🔍 Method 19 - Found image-related property at ${currentPath}:`, value);
              
              if (value instanceof ImageBitmap) {
                try {
                  const canvas = document.createElement('canvas');
                  const ctx = canvas.getContext('2d');
                  canvas.width = value.width;
                  canvas.height = value.height;
                  ctx.drawImage(value, 0, 0);
                  extractedMetadata.thumbnail = canvas.toDataURL();
                  vrmExportDbg(`🔍 Method 19 - Found ImageBitmap at ${currentPath} and converted to data URL`);
                  return true;
                } catch (error) {
                  vrmExportDbg(`❌ Failed to convert ImageBitmap at ${currentPath}:`, error);
                }
              } else if (value instanceof Image) {
                extractedMetadata.thumbnail = value.src;
                vrmExportDbg(`🔍 Method 19 - Found Image at ${currentPath}:`, value.src);
                return true;
              } else if (typeof value === 'string' && (value.startsWith('data:image/') || value.startsWith('iVBORw0KGgo') || value.startsWith('/9j/'))) {
                extractedMetadata.thumbnail = value;
                vrmExportDbg(`🔍 Method 19 - Found base64 image at ${currentPath}`);
                return true;
              }
            }
            
            // Recursively search nested objects (but avoid infinite loops)
            if (typeof value === 'object' && value !== null && !Array.isArray(value) && currentPath.split('.').length < 5) {
              if (searchForImages(value, currentPath)) {
                return true;
              }
            }
          }
          return false;
        }
        
        searchForImages(sceneManager.currentVRM);
      }
      
      // Method 20: Try to access image data from GLTF parser JSON structure
      if (!extractedMetadata.thumbnail && sceneManager.currentVRM && sceneManager.currentVRM.userData && sceneManager.currentVRM.userData.gltf) {
        const gltf = sceneManager.currentVRM.userData.gltf;
        vrmExportDbg(`🔍 Method 20 - Trying to access image data from GLTF parser JSON structure...`);
        vrmExportDbg(`🔍 GLTF parser exists:`, !!gltf.parser);
        vrmExportDbg(`🔍 GLTF parser.json exists:`, !!gltf.parser?.json);
        vrmExportDbg(`🔍 GLTF parser.json.images exists:`, !!gltf.parser?.json?.images);
        vrmExportDbg(`🔍 GLTF parser.json.images length:`, gltf.parser?.json?.images?.length);
        vrmExportDbg(`🔍 GLTF parser.json.textures exists:`, !!gltf.parser?.json?.textures);
        vrmExportDbg(`🔍 GLTF parser.json.textures length:`, gltf.parser?.json?.textures?.length);
        
        if (gltf.parser && gltf.parser.json && gltf.parser.json.images && Array.isArray(gltf.parser.json.images)) {
          vrmExportDbg(`🔍 Method 20 - Found GLTF parser JSON images array with ${gltf.parser.json.images.length} images`);
          
          // Check if VRM metadata has a texture index
          if (vrmMeta.texture !== undefined && vrmMeta.texture !== -1 && vrmMeta.texture < gltf.parser.json.images.length) {
            vrmExportDbg(`🔍 Method 20 - VRM texture index ${vrmMeta.texture} is valid for images array`);
            const imageRef = gltf.parser.json.images[vrmMeta.texture];
            vrmExportDbg(`🔍 Method 20 - Image reference at index ${vrmMeta.texture}:`, imageRef);
            
            // Check if the image reference has a URI or bufferView
            if (imageRef.uri) {
              vrmExportDbg(`🔍 Method 20 - Found image URI:`, imageRef.uri);
              // Check if it's a data URL
              if (imageRef.uri.startsWith('data:image/')) {
                extractedMetadata.thumbnail = imageRef.uri;
                vrmExportDbg(`🔍 Method 20 - Set thumbnail from data URL URI`);
              } else {
                // Try to resolve the URI to a data URL
                try {
                  // For now, just use the URI as is
                  extractedMetadata.thumbnail = imageRef.uri;
                  vrmExportDbg(`🔍 Method 20 - Set thumbnail from URI:`, imageRef.uri);
                } catch (error) {
                  vrmExportDbg(`❌ Failed to resolve image URI:`, error);
                }
              }
            } else if (imageRef.bufferView !== undefined) {
              vrmExportDbg(`🔍 Method 20 - Found image bufferView:`, imageRef.bufferView);
              // Try to access the buffer data
              if (gltf.parser.json.bufferViews && gltf.parser.json.bufferViews[imageRef.bufferView]) {
                const bufferView = gltf.parser.json.bufferViews[imageRef.bufferView];
                vrmExportDbg(`🔍 Method 20 - Buffer view:`, bufferView);
                
                // Try to access the buffer data
                if (gltf.parser.json.buffers && gltf.parser.json.buffers[bufferView.buffer]) {
                  const buffer = gltf.parser.json.buffers[bufferView.buffer];
                  vrmExportDbg(`🔍 Method 20 - Buffer:`, buffer);
                  
                  // Check if buffer has URI
                  if (buffer.uri) {
                    vrmExportDbg(`🔍 Method 20 - Buffer URI:`, buffer.uri);
                    if (buffer.uri.startsWith('data:image/')) {
                      extractedMetadata.thumbnail = buffer.uri;
                      vrmExportDbg(`🔍 Method 20 - Set thumbnail from buffer data URL`);
                    }
                  }
                }
              }
            }
          } else {
            vrmExportDbg(`🔍 Method 20 - VRM texture index ${vrmMeta.texture} is invalid or undefined`);
            vrmExportDbg(`🔍 Method 20 - Trying to find any image in the images array...`);
            
            // Try to find any image that might be a thumbnail
            for (let i = 0; i < gltf.parser.json.images.length; i++) {
              const imageRef = gltf.parser.json.images[i];
              vrmExportDbg(`🔍 Method 20 - Checking image ${i}:`, imageRef);
              
              if (imageRef.uri && imageRef.uri.startsWith('data:image/')) {
                extractedMetadata.thumbnail = imageRef.uri;
                vrmExportDbg(`🔍 Method 20 - Found data URL image at index ${i}`);
                break;
              }
            }
          }
        }
      }
      
      // Method 21: Try to use GLTF parser methods to resolve image data
      if (!extractedMetadata.thumbnail && sceneManager.currentVRM && sceneManager.currentVRM.userData && sceneManager.currentVRM.userData.gltf) {
        const gltf = sceneManager.currentVRM.userData.gltf;
        vrmExportDbg(`🔍 Method 21 - Trying to use GLTF parser methods to resolve image data...`);
        vrmExportDbg(`🔍 GLTF parser methods:`, Object.keys(gltf.parser || {}));
        
        if (gltf.parser) {
          // Check if parser has methods to resolve images
          const parserMethods = Object.keys(gltf.parser);
          vrmExportDbg(`🔍 Available parser methods:`, parserMethods);
          
          // Look for image-related methods
          for (const method of parserMethods) {
            if (method.toLowerCase().includes('image') || method.toLowerCase().includes('texture') || method.toLowerCase().includes('resolve') || method.toLowerCase().includes('load')) {
              vrmExportDbg(`🔍 Found potential image method: ${method}`);
              try {
                const result = gltf.parser[method];
                vrmExportDbg(`🔍 Method ${method} result:`, result);
                
                // Check if the result is a function we can call
                if (typeof result === 'function') {
                  vrmExportDbg(`🔍 Method ${method} is a function, trying to call it...`);
                  try {
                    const callResult = result();
                    vrmExportDbg(`🔍 Method ${method} call result:`, callResult);
                  } catch (error) {
                    vrmExportDbg(`❌ Failed to call method ${method}:`, error);
                  }
                }
              } catch (error) {
                vrmExportDbg(`❌ Failed to access method ${method}:`, error);
              }
            }
          }
          
          // Try to access parser's image data directly
          if (gltf.parser.images && Array.isArray(gltf.parser.images)) {
            vrmExportDbg(`🔍 Method 21 - Found parser.images array with ${gltf.parser.images.length} images`);
            
            // Check if VRM metadata has a texture index
            if (vrmMeta.texture !== undefined && vrmMeta.texture !== -1 && vrmMeta.texture < gltf.parser.images.length) {
              const imageData = gltf.parser.images[vrmMeta.texture];
              vrmExportDbg(`🔍 Method 21 - Image data at index ${vrmMeta.texture}:`, imageData);
              
              if (imageData instanceof ImageBitmap) {
                try {
                  const canvas = document.createElement('canvas');
                  const ctx = canvas.getContext('2d');
                  canvas.width = imageData.width;
                  canvas.height = imageData.height;
                  ctx.drawImage(imageData, 0, 0);
                  extractedMetadata.thumbnail = canvas.toDataURL();
                  vrmExportDbg(`🔍 Method 21 - Converted ImageBitmap to data URL`);
                } catch (error) {
                  vrmExportDbg(`❌ Failed to convert ImageBitmap:`, error);
                }
              } else if (imageData instanceof Image) {
                extractedMetadata.thumbnail = imageData.src;
                vrmExportDbg(`🔍 Method 21 - Set thumbnail from Image src:`, imageData.src);
              } else if (typeof imageData === 'string' && imageData.startsWith('data:image/')) {
                extractedMetadata.thumbnail = imageData;
                vrmExportDbg(`🔍 Method 21 - Set thumbnail from data URL string`);
              }
            } else {
              vrmExportDbg(`🔍 Method 21 - VRM texture index ${vrmMeta.texture} is invalid, trying to find any image...`);
              
              // Try to find any image that might be a thumbnail
              for (let i = 0; i < gltf.parser.images.length; i++) {
                const imageData = gltf.parser.images[i];
                vrmExportDbg(`🔍 Method 21 - Checking parser image ${i}:`, imageData);
                
                if (imageData instanceof ImageBitmap) {
                  try {
                    const canvas = document.createElement('canvas');
                    const ctx = canvas.getContext('2d');
                    canvas.width = imageData.width;
                    canvas.height = imageData.height;
                    ctx.drawImage(imageData, 0, 0);
                    extractedMetadata.thumbnail = canvas.toDataURL();
                    vrmExportDbg(`🔍 Method 21 - Found and converted ImageBitmap at index ${i}`);
                    break;
                  } catch (error) {
                    vrmExportDbg(`❌ Failed to convert ImageBitmap at index ${i}:`, error);
                  }
                } else if (imageData instanceof Image) {
                  extractedMetadata.thumbnail = imageData.src;
                  vrmExportDbg(`🔍 Method 21 - Found Image at index ${i}:`, imageData.src);
                  break;
                } else if (typeof imageData === 'string' && imageData.startsWith('data:image/')) {
                  extractedMetadata.thumbnail = imageData;
                  vrmExportDbg(`🔍 Method 21 - Found data URL at index ${i}`);
                  break;
                }
              }
            }
          }
        }
      }
      
      // Method 22: Try to decode bufferView data from GLTF parser JSON structure
      if (!extractedMetadata.thumbnail && sceneManager.currentVRM && sceneManager.currentVRM.userData && sceneManager.currentVRM.userData.gltf) {
        try {
          const gltf = sceneManager.currentVRM.userData.gltf;
          vrmExportDbg(`🔍 Method 22 - Trying to decode bufferView data from GLTF parser JSON structure...`);
        
        if (gltf.parser && gltf.parser.json && gltf.parser.json.images && Array.isArray(gltf.parser.json.images)) {
          vrmExportDbg(`🔍 Method 22 - Found GLTF parser JSON images array with ${gltf.parser.json.images.length} images`);
          
          // Try to find the thumbnail image (look for one with a name that suggests it's a thumbnail)
          let thumbnailImageRef = null;
          let thumbnailIndex = -1;
          
          // First, try to find an image with a name that suggests it's a thumbnail
          // Prioritize specific thumbnail names over generic "avatar" names
          for (let i = 0; i < gltf.parser.json.images.length; i++) {
            const imageRef = gltf.parser.json.images[i];
            vrmExportDbg(`🔍 Method 22 - Checking image ${i}:`, imageRef);
            
            if (imageRef.name && (
              imageRef.name.toLowerCase().includes('thumbnail') || 
              imageRef.name.toLowerCase().includes('preview') || 
              imageRef.name.toLowerCase().includes('screenshot') ||
              imageRef.name.toLowerCase().includes('icon') ||
              imageRef.name.toLowerCase().includes('sifr') ||
              imageRef.name.toLowerCase().includes('v2e')
            )) {
              vrmExportDbg(`🔍 Method 22 - Found potential thumbnail image at index ${i} with name: ${imageRef.name}`);
              thumbnailImageRef = imageRef;
              thumbnailIndex = i;
              break;
            }
          }
          
          // If no specific thumbnail found, try generic avatar names (but only if no specific thumbnail was found)
          if (!thumbnailImageRef) {
            for (let i = 0; i < gltf.parser.json.images.length; i++) {
              const imageRef = gltf.parser.json.images[i];
              vrmExportDbg(`🔍 Method 22 - Checking image ${i} for generic avatar:`, imageRef);
              
              if (imageRef.name && imageRef.name.toLowerCase().includes('avatar')) {
                vrmExportDbg(`🔍 Method 22 - Found generic avatar image at index ${i} with name: ${imageRef.name}`);
                thumbnailImageRef = imageRef;
                thumbnailIndex = i;
                break;
              }
            }
          }
          
          // If no specific thumbnail found, try to use the VRM texture index
          if (!thumbnailImageRef && vrmMeta.texture !== undefined && vrmMeta.texture !== -1 && vrmMeta.texture < gltf.parser.json.images.length) {
            vrmExportDbg(`🔍 Method 22 - Using VRM texture index ${vrmMeta.texture}`);
            thumbnailImageRef = gltf.parser.json.images[vrmMeta.texture];
            thumbnailIndex = vrmMeta.texture;
          }
          
          // If still no thumbnail found, try the last image (often the thumbnail)
          if (!thumbnailImageRef && gltf.parser.json.images.length > 0) {
            vrmExportDbg(`🔍 Method 22 - Trying last image as thumbnail`);
            thumbnailIndex = gltf.parser.json.images.length - 1;
            thumbnailImageRef = gltf.parser.json.images[thumbnailIndex];
          }
          
          if (thumbnailImageRef) {
            vrmExportDbg(`🔍 Method 22 - Found thumbnail image reference at index ${thumbnailIndex}:`, thumbnailImageRef);
            
            // Try to resolve the image data
            if (thumbnailImageRef.uri) {
              vrmExportDbg(`🔍 Method 22 - Found image URI:`, thumbnailImageRef.uri);
              if (thumbnailImageRef.uri.startsWith('data:image/')) {
                extractedMetadata.thumbnail = thumbnailImageRef.uri;
                vrmExportDbg(`🔍 Method 22 - Set thumbnail from data URL URI`);
              } else {
                // Try to resolve the URI to a data URL
                try {
                  extractedMetadata.thumbnail = thumbnailImageRef.uri;
                  vrmExportDbg(`🔍 Method 22 - Set thumbnail from URI:`, thumbnailImageRef.uri);
                } catch (error) {
                  vrmExportDbg(`❌ Failed to resolve image URI:`, error);
                }
              }
            } else if (thumbnailImageRef.bufferView !== undefined) {
              vrmExportDbg(`🔍 Method 22 - Processing bufferView ${thumbnailImageRef.bufferView} for image:`, thumbnailImageRef);
              vrmExportDbg(`🔍 Method 22 - Found image bufferView:`, thumbnailImageRef.bufferView);
              
              // Try to decode the bufferView data
              try {
                vrmExportDbg(`🔍 Method 22 - Checking bufferViews array:`, gltf.parser.json.bufferViews);
                vrmExportDbg(`🔍 Method 22 - BufferView index ${thumbnailImageRef.bufferView} exists:`, !!gltf.parser.json.bufferViews[thumbnailImageRef.bufferView]);
                
                if (gltf.parser.json.bufferViews && gltf.parser.json.bufferViews[thumbnailImageRef.bufferView]) {
                  const bufferView = gltf.parser.json.bufferViews[thumbnailImageRef.bufferView];
                  vrmExportDbg(`🔍 Method 22 - Buffer view:`, bufferView);
                  
                  vrmExportDbg(`🔍 Method 22 - Checking buffers array:`, gltf.parser.json.buffers);
                  vrmExportDbg(`🔍 Method 22 - Buffer index ${bufferView.buffer} exists:`, !!gltf.parser.json.buffers[bufferView.buffer]);
                  
                  if (gltf.parser.json.buffers && gltf.parser.json.buffers[bufferView.buffer]) {
                    const buffer = gltf.parser.json.buffers[bufferView.buffer];
                    vrmExportDbg(`🔍 Method 22 - Buffer:`, buffer);
                    
                    // Check if buffer has URI (data URL)
                    if (buffer.uri) {
                      vrmExportDbg(`🔍 Method 22 - Buffer URI:`, buffer.uri);
                      if (buffer.uri.startsWith('data:image/')) {
                        extractedMetadata.thumbnail = buffer.uri;
                        vrmExportDbg(`🔍 Method 22 - Set thumbnail from buffer data URL`);
                      } else if (buffer.uri.startsWith('data:application/octet-stream')) {
                        // Try to decode base64 buffer data
                        try {
                          vrmExportDbg(`🔍 Method 22 - Starting base64 buffer decoding...`);
                          const base64Data = buffer.uri.split(',')[1];
                          vrmExportDbg(`🔍 Method 22 - Base64 data length:`, base64Data?.length);
                          const binaryString = atob(base64Data);
                          const bytes = new Uint8Array(binaryString.length);
                          for (let i = 0; i < binaryString.length; i++) {
                            bytes[i] = binaryString.charCodeAt(i);
                          }
                          vrmExportDbg(`🔍 Method 22 - Created Uint8Array with ${bytes.length} bytes`);
                          
                          // Try to create a blob and convert to data URL
                          const blob = new Blob([bytes], { type: thumbnailImageRef.mimeType || 'image/jpeg' });
                          vrmExportDbg(`🔍 Method 22 - Created blob with size:`, blob.size);
                          const reader = new FileReader();
                          
                          // Use Promise to handle async FileReader
                          vrmExportDbg(`🔍 Method 22 - Starting FileReader operation...`);
                          vrmExportDbg(`🔍 Method 22 - Blob size before FileReader:`, blob.size);
                          vrmExportDbg(`🔍 Method 22 - Blob type before FileReader:`, blob.type);
                          
                          // Try to create data URL directly from base64 data first (more reliable)
                          try {
                            vrmExportDbg(`🔍 Method 22 - Creating data URL directly from base64 data`);
                            vrmExportDbg(`🔍 Method 22 - Base64 data length:`, base64Data?.length);
                            vrmExportDbg(`🔍 Method 22 - Base64 data starts with:`, base64Data?.substring(0, 50));
                            
                            // Validate base64 data
                            if (!base64Data || base64Data.length === 0) {
                              throw new Error('Base64 data is empty or invalid');
                            }
                            
                            // Check if base64 data looks valid (basic validation)
                            const base64Regex = /^[A-Za-z0-9+/]*={0,2}$/;
                            if (!base64Regex.test(base64Data)) {
                              vrmExportDbg(`⚠️ Method 22 - Base64 data may be invalid, but proceeding anyway`);
                            }
                            
                            const mimeType = thumbnailImageRef.mimeType || 'image/jpeg';
                            const directDataUrl = `data:${mimeType};base64,${base64Data}`;
                            
                            // Test if the data URL is valid by creating an image (synchronous validation)
                            const testImg = new Image();
                            const validationPromise = new Promise((resolve, reject) => {
                              testImg.onload = function() {
                                vrmExportDbg(`✅ Method 22 - Data URL validation successful, image loaded`);
                                vrmExportDbg(`✅ Method 22 - Image dimensions: ${testImg.naturalWidth} x ${testImg.naturalHeight}`);
                                resolve(directDataUrl);
                              };
                              testImg.onerror = function() {
                                vrmExportDbg(`❌ Method 22 - Data URL validation failed, image failed to load`);
                                reject(new Error('Data URL validation failed'));
                              };
                              testImg.src = directDataUrl;
                            });
                            
                            // Wait for validation to complete
                            const validatedDataUrl = await validationPromise;
                            extractedMetadata.thumbnail = validatedDataUrl;
                            vrmExportDbg(`🔍 Method 22 - Direct data URL creation successful, length:`, validatedDataUrl?.length);
                            vrmExportDbg(`🔍 Method 22 - extractedMetadata.thumbnail after direct creation:`, extractedMetadata.thumbnail);
                          } catch (directError) {
                            vrmExportDbg(`❌ Method 22 - Direct data URL creation failed:`, directError);
                            
                            // Fallback to FileReader if direct creation fails
                            try {
                              const reader = new FileReader();
                              const dataUrl = await Promise.race([
                                new Promise((resolve, reject) => {
                                  let resolved = false;
                                  
                                  reader.onload = function() {
                                    if (resolved) return;
                                    resolved = true;
                                    vrmExportDbg(`🔍 Method 22 - FileReader onload triggered, result length:`, reader.result?.length);
                                    vrmExportDbg(`🔍 Method 22 - FileReader result type:`, typeof reader.result);
                                    vrmExportDbg(`🔍 Method 22 - FileReader result starts with:`, reader.result?.substring(0, 50));
                                    vrmExportDbg(`🔍 Method 22 - FileReader result is valid:`, !!reader.result);
                                    vrmExportDbg(`🔍 Method 22 - FileReader result is data URL:`, reader.result?.startsWith('data:'));
                                    resolve(reader.result);
                                  };
                                  
                                  reader.onerror = function() {
                                    if (resolved) return;
                                    resolved = true;
                                    vrmExportDbg(`❌ Method 22 - FileReader onerror triggered`);
                                    vrmExportDbg(`❌ Method 22 - FileReader error:`, reader.error);
                                    reject(new Error('Failed to read blob'));
                                  };
                                  
                                  reader.onabort = function() {
                                    if (resolved) return;
                                    resolved = true;
                                    vrmExportDbg(`❌ Method 22 - FileReader onabort triggered`);
                                    reject(new Error('FileReader aborted'));
                                  };
                                  
                                  try {
                                    vrmExportDbg(`🔍 Method 22 - Calling reader.readAsDataURL(blob)...`);
                                    vrmExportDbg(`🔍 Method 22 - Blob size: ${blob.size}, type: ${blob.type}`);
                                    reader.readAsDataURL(blob);
                                    vrmExportDbg(`🔍 Method 22 - reader.readAsDataURL(blob) called successfully`);
                                  } catch (error) {
                                    if (resolved) return;
                                    resolved = true;
                                    vrmExportDbg(`❌ Method 22 - Error calling reader.readAsDataURL(blob):`, error);
                                    reject(error);
                                  }
                                }),
                                new Promise((_, reject) => {
                                  setTimeout(() => {
                                    vrmExportDbg(`❌ Method 22 - FileReader timeout after 3s`);
                                    reject(new Error('FileReader timeout'));
                                  }, 3000);
                                })
                              ]);
                              
                              if (dataUrl && dataUrl.startsWith('data:')) {
                                extractedMetadata.thumbnail = dataUrl;
                                vrmExportDbg(`🔍 Method 22 - Set thumbnail from FileReader, length:`, dataUrl?.length);
                                vrmExportDbg(`🔍 Method 22 - extractedMetadata.thumbnail after FileReader:`, extractedMetadata.thumbnail);
                              } else {
                                vrmExportDbg(`❌ Method 22 - FileReader returned invalid result:`, dataUrl);
                                vrmExportDbg(`❌ Method 22 - Result type:`, typeof dataUrl);
                                vrmExportDbg(`❌ Method 22 - Result starts with data::`, dataUrl?.startsWith('data:'));
                              }
                            } catch (fileReaderError) {
                              vrmExportDbg(`❌ Method 22 - FileReader fallback also failed:`, fileReaderError);
                            }
                          }
                        } catch (error) {
                          vrmExportDbg(`❌ Failed to decode buffer data:`, error);
                        }
                      }
                    } else if (buffer.byteLength) {
                      // Try to access the buffer data directly
                      vrmExportDbg(`🔍 Method 22 - Buffer has byteLength:`, buffer.byteLength);
                      
                      // Check if we can access the buffer data through the parser
                      // Try to use the parser's getDependency method to get the actual buffer data
                      try {
                        const bufferData = await gltf.parser.getDependency('buffer', bufferView.buffer);
                        vrmExportDbg(`🔍 Method 22 - Buffer data from getDependency:`, bufferData);
                        vrmExportDbg(`🔍 Method 22 - Buffer data type:`, bufferData?.constructor?.name);
                        vrmExportDbg(`🔍 Method 22 - Buffer data byteLength:`, bufferData?.byteLength);
                        
                        if (bufferData instanceof ArrayBuffer) {
                          try {
                            vrmExportDbg(`🔍 Method 22 - Found ArrayBuffer with size:`, bufferData.byteLength);
                            
                            // Extract the correct slice of the buffer using byteOffset and byteLength
                            const imageData = bufferData.slice(bufferView.byteOffset, bufferView.byteOffset + bufferView.byteLength);
                            vrmExportDbg(`🔍 Method 22 - Extracted image data slice with size:`, imageData.byteLength);
                            
                            const blob = new Blob([imageData], { type: thumbnailImageRef.mimeType || 'image/jpeg' });
                            vrmExportDbg(`🔍 Method 22 - Created blob from ArrayBuffer with size:`, blob.size);
                            const reader = new FileReader();
                            
                            // Use Promise to handle async FileReader
                            vrmExportDbg(`🔍 Method 22 - Starting FileReader operation for ArrayBuffer...`);
                            vrmExportDbg(`🔍 Method 22 - ArrayBuffer blob size before FileReader:`, blob.size);
                            vrmExportDbg(`🔍 Method 22 - ArrayBuffer blob type before FileReader:`, blob.type);
                            
                            // Try to create data URL directly from ArrayBuffer first (more reliable)
                            try {
                              vrmExportDbg(`🔍 Method 22 - Creating data URL directly from ArrayBuffer`);
                              vrmExportDbg(`🔍 Method 22 - Image data size:`, imageData.byteLength);
                              vrmExportDbg(`🔍 Method 22 - Image data type:`, imageData.constructor.name);
                              
                              // Validate ArrayBuffer
                              if (!imageData || imageData.byteLength === 0) {
                                throw new Error('Image data is empty or invalid');
                              }
                              
                              // Check if ArrayBuffer is too large for direct conversion
                              if (imageData.byteLength > 10 * 1024 * 1024) { // 10MB limit
                                vrmExportDbg(`⚠️ Method 22 - ArrayBuffer too large for direct conversion (${imageData.byteLength} bytes), skipping direct method`);
                                throw new Error('ArrayBuffer too large for direct conversion');
                              }
                              
                              const mimeType = thumbnailImageRef.mimeType || 'image/jpeg';
                              
                              // Optimized base64 conversion for large buffers
                              let base64String;
                              if (imageData.byteLength > 1024 * 1024) { // 1MB threshold
                                vrmExportDbg(`🔍 Method 22 - Using chunked base64 conversion for large buffer`);
                                const uint8Array = new Uint8Array(imageData);
                                const chunkSize = 1024 * 1024; // 1MB chunks
                                let result = '';
                                
                                for (let i = 0; i < uint8Array.length; i += chunkSize) {
                                  const chunk = uint8Array.slice(i, i + chunkSize);
                                  result += btoa(String.fromCharCode(...chunk));
                                }
                                base64String = result;
                              } else {
                                base64String = btoa(String.fromCharCode(...new Uint8Array(imageData)));
                              }
                              
                              vrmExportDbg(`🔍 Method 22 - Base64 string length:`, base64String?.length);
                              vrmExportDbg(`🔍 Method 22 - Base64 string starts with:`, base64String?.substring(0, 50));
                              
                              const directDataUrl = `data:${mimeType};base64,${base64String}`;
                              
                              // Test if the data URL is valid by creating an image (synchronous validation)
                              const testImg = new Image();
                              const validationPromise = new Promise((resolve, reject) => {
                                testImg.onload = function() {
                                  vrmExportDbg(`✅ Method 22 - ArrayBuffer data URL validation successful, image loaded`);
                                  vrmExportDbg(`✅ Method 22 - Image dimensions: ${testImg.naturalWidth} x ${testImg.naturalHeight}`);
                                  resolve(directDataUrl);
                                };
                                testImg.onerror = function() {
                                  vrmExportDbg(`❌ Method 22 - ArrayBuffer data URL validation failed, image failed to load`);
                                  reject(new Error('ArrayBuffer data URL validation failed'));
                                };
                                testImg.src = directDataUrl;
                              });
                              
                              // Wait for validation to complete
                              const validatedDataUrl = await validationPromise;
                              extractedMetadata.thumbnail = validatedDataUrl;
                              vrmExportDbg(`🔍 Method 22 - Direct ArrayBuffer data URL creation successful, length:`, validatedDataUrl?.length);
                              vrmExportDbg(`🔍 Method 22 - extractedMetadata.thumbnail after direct ArrayBuffer creation:`, extractedMetadata.thumbnail);
                            } catch (directError) {
                              vrmExportDbg(`❌ Method 22 - Direct ArrayBuffer data URL creation failed:`, directError);
                              
                              // Fallback to FileReader if direct creation fails
                              try {
                                // Check if blob is too large for FileReader
                                if (blob.size > 50 * 1024 * 1024) { // 50MB limit
                                  vrmExportDbg(`⚠️ Method 22 - Blob too large for FileReader (${blob.size} bytes), skipping FileReader fallback`);
                                  throw new Error('Blob too large for FileReader');
                                }
                                
                                const reader = new FileReader();
                                const dataUrl = await Promise.race([
                                  new Promise((resolve, reject) => {
                                    let resolved = false;
                                    
                                    reader.onload = function() {
                                      if (resolved) return;
                                      resolved = true;
                                      vrmExportDbg(`🔍 Method 22 - FileReader onload triggered for ArrayBuffer, result length:`, reader.result?.length);
                                      vrmExportDbg(`🔍 Method 22 - FileReader result type for ArrayBuffer:`, typeof reader.result);
                                      vrmExportDbg(`🔍 Method 22 - FileReader result starts with for ArrayBuffer:`, reader.result?.substring(0, 50));
                                      vrmExportDbg(`🔍 Method 22 - FileReader result is valid for ArrayBuffer:`, !!reader.result);
                                      vrmExportDbg(`🔍 Method 22 - FileReader result is data URL:`, reader.result?.startsWith('data:'));
                                      resolve(reader.result);
                                    };
                                    
                                    reader.onerror = function() {
                                      if (resolved) return;
                                      resolved = true;
                                      vrmExportDbg(`❌ Method 22 - FileReader onerror triggered for ArrayBuffer`);
                                      vrmExportDbg(`❌ Method 22 - FileReader error for ArrayBuffer:`, reader.error);
                                      reject(new Error('Failed to read ArrayBuffer'));
                                    };
                                    
                                    reader.onabort = function() {
                                      if (resolved) return;
                                      resolved = true;
                                      vrmExportDbg(`❌ Method 22 - FileReader onabort triggered for ArrayBuffer`);
                                      reject(new Error('FileReader aborted for ArrayBuffer'));
                                    };
                                    
                                    try {
                                      vrmExportDbg(`🔍 Method 22 - Calling reader.readAsDataURL(blob) for ArrayBuffer...`);
                                      vrmExportDbg(`🔍 Method 22 - Blob size: ${blob.size}, type: ${blob.type}`);
                                      reader.readAsDataURL(blob);
                                      vrmExportDbg(`🔍 Method 22 - reader.readAsDataURL(blob) called successfully for ArrayBuffer`);
                                    } catch (error) {
                                      if (resolved) return;
                                      resolved = true;
                                      vrmExportDbg(`❌ Method 22 - Error calling reader.readAsDataURL(blob) for ArrayBuffer:`, error);
                                      reject(error);
                                    }
                                  }),
                                  new Promise((_, reject) => {
                                    setTimeout(() => {
                                      vrmExportDbg(`❌ Method 22 - FileReader timeout for ArrayBuffer after 4s`);
                                      reject(new Error('FileReader timeout for ArrayBuffer'));
                                    }, 4000);
                                  })
                                ]);
                                
                                if (dataUrl && dataUrl.startsWith('data:')) {
                                  extractedMetadata.thumbnail = dataUrl;
                                  vrmExportDbg(`🔍 Method 22 - Set thumbnail from ArrayBuffer FileReader, length:`, dataUrl?.length);
                                  vrmExportDbg(`🔍 Method 22 - extractedMetadata.thumbnail after ArrayBuffer FileReader:`, extractedMetadata.thumbnail);
                                } else {
                                  vrmExportDbg(`❌ Method 22 - FileReader returned invalid result for ArrayBuffer:`, dataUrl);
                                  vrmExportDbg(`❌ Method 22 - Result type for ArrayBuffer:`, typeof dataUrl);
                                  vrmExportDbg(`❌ Method 22 - Result starts with data: for ArrayBuffer:`, dataUrl?.startsWith('data:'));
                                }
                              } catch (fileReaderError) {
                                vrmExportDbg(`❌ Method 22 - ArrayBuffer FileReader fallback also failed:`, fileReaderError);
                                
                                // Final fallback: Create a simple placeholder thumbnail
                                try {
                                  vrmExportDbg(`🔄 Method 22 - Creating placeholder thumbnail as final fallback`);
                                  const canvas = document.createElement('canvas');
                                  canvas.width = 256;
                                  canvas.height = 256;
                                  const ctx = canvas.getContext('2d');
                                  
                                  // Create a simple gradient background
                                  const gradient = ctx.createLinearGradient(0, 0, 256, 256);
                                  gradient.addColorStop(0, '#4a90e2');
                                  gradient.addColorStop(1, '#357abd');
                                  ctx.fillStyle = gradient;
                                  ctx.fillRect(0, 0, 256, 256);
                                  
                                  // Add text
                                  ctx.fillStyle = 'white';
                                  ctx.font = '16px Arial';
                                  ctx.textAlign = 'center';
                                  ctx.fillText('VRM Model', 128, 128);
                                  ctx.fillText('Thumbnail', 128, 150);
                                  
                                  const placeholderDataUrl = canvas.toDataURL('image/png');
                                  extractedMetadata.thumbnail = placeholderDataUrl;
                                  vrmExportDbg(`✅ Method 22 - Created placeholder thumbnail as fallback`);
                                } catch (placeholderError) {
                                  vrmExportDbg(`❌ Method 22 - Even placeholder creation failed:`, placeholderError);
                                }
                              }
                            }
                          } catch (error) {
                            vrmExportDbg(`❌ Failed to convert ArrayBuffer to data URL:`, error);
                          }
                        }
                      } catch (getDependencyError) {
                        vrmExportDbg(`❌ Method 22 - Failed to get buffer from getDependency:`, getDependencyError);
                      }
                    }
                  }
                }
              } catch (error) {
                vrmExportDbg(`❌ Failed to decode bufferView data:`, error);
              }
              
              // Check if thumbnail was set after bufferView processing
              vrmExportDbg(`🔍 Method 22 - extractedMetadata.thumbnail after bufferView processing:`, extractedMetadata.thumbnail);
            }
          } else {
            vrmExportDbg(`🔍 Method 22 - No thumbnail image reference found`);
          }
        }
        } catch (error) {
          vrmExportDbg(`❌ Method 22 - Error in bufferView decoding:`, error);
        }
      }
      
      // Final check after all async operations
      vrmExportDbg('🔍 Final check - extractedMetadata.thumbnail after all methods:', extractedMetadata.thumbnail);
      vrmExportDbg('🔍 Final check - thumbnail type:', typeof extractedMetadata.thumbnail);
      vrmExportDbg('🔍 Final check - thumbnail length:', extractedMetadata.thumbnail?.length);
      vrmExportDbg('🔍 Final check - thumbnail starts with data::', extractedMetadata.thumbnail?.startsWith('data:'));
      vrmExportDbg('🔍 Final check - thumbnail is truthy:', !!extractedMetadata.thumbnail);
      
      // Additional validation for thumbnail
      if (extractedMetadata.thumbnail && extractedMetadata.thumbnail.startsWith('data:')) {
        vrmExportDbg('✅ Final check - Thumbnail appears to be valid data URL');
        
        // Test if the thumbnail can be loaded
        const testImg = new Image();
        testImg.onload = function() {
          vrmExportDbg('✅ Final check - Thumbnail validation successful, image loaded');
          vrmExportDbg('✅ Final check - Thumbnail dimensions:', testImg.naturalWidth, 'x', testImg.naturalHeight);
        };
        testImg.onerror = function() {
          vrmExportDbg('❌ Final check - Thumbnail validation failed, image failed to load');
          vrmExportDbg('❌ Final check - Invalid thumbnail URL:', extractedMetadata.thumbnail);
        };
        testImg.src = extractedMetadata.thumbnail;
      } else if (extractedMetadata.thumbnail) {
        vrmExportDbg('⚠️ Final check - Thumbnail exists but is not a data URL:', extractedMetadata.thumbnail);
      } else {
        vrmExportDbg('❌ Final check - No thumbnail found after all methods');
      }
      
      // Try to extract VRM thumbnail from VRM object properties as final fallback
      if (!extractedMetadata.thumbnail && sceneManager.currentVRM) {
        vrmExportDbg(`🔍 Final fallback - Checking VRM object properties for thumbnail...`);
        
        // Check if VRM has any image-related properties
        for (const key of Object.keys(sceneManager.currentVRM)) {
          if (key.toLowerCase().includes('image') || key.toLowerCase().includes('texture') || key.toLowerCase().includes('thumbnail')) {
            vrmExportDbg(`🔍 VRM ${key}:`, sceneManager.currentVRM[key]);
            if (sceneManager.currentVRM[key] && typeof sceneManager.currentVRM[key] === 'object') {
              vrmExportDbg(`🔍 VRM ${key} structure:`, Object.keys(sceneManager.currentVRM[key]));
              
              // Check if this property contains an image
              if (sceneManager.currentVRM[key].image && sceneManager.currentVRM[key].image instanceof ImageBitmap) {
                try {
                  const canvas = document.createElement('canvas');
                  const ctx = canvas.getContext('2d');
                  canvas.width = sceneManager.currentVRM[key].image.width;
                  canvas.height = sceneManager.currentVRM[key].image.height;
                  ctx.drawImage(sceneManager.currentVRM[key].image, 0, 0);
                  extractedMetadata.thumbnail = canvas.toDataURL();
                  vrmExportDbg(`🔍 Found thumbnail in VRM ${key} and converted to data URL`);
                  break;
                } catch (error) {
                  vrmExportDbg(`❌ Failed to convert thumbnail from VRM ${key}:`, error);
                }
              }
            }
          }
        }
      }

      // Try to extract VRM image/thumbnail if available
      if (sceneManager.currentVRM && sceneManager.currentVRM.scene) {
        // Look for textures in the VRM scene
        const textures = [];
        vrmExportDbg('🔍 Starting texture extraction from VRM scene...');
        
        // Look for potential thumbnail textures first
        let thumbnailTexture = null;
        sceneManager.currentVRM.scene.traverse((child) => {
          if (child.isMesh && child.material) {
            // Check if this might be a thumbnail texture
            if (child.name && (child.name.toLowerCase().includes('thumbnail') || 
                               child.name.toLowerCase().includes('preview') || 
                               child.name.toLowerCase().includes('screenshot'))) {
              vrmExportDbg('🔍 Found potential thumbnail mesh:', child.name);
              if (child.material.map) {
                thumbnailTexture = child.material.map;
                vrmExportDbg('🔍 Found thumbnail texture:', thumbnailTexture);
              }
            }
          }
        });
        
        // If we found a thumbnail texture, convert it
        if (thumbnailTexture) {
          let thumbnailUrl = null;
          if (thumbnailTexture.image?.src) {
            thumbnailUrl = thumbnailTexture.image.src;
          } else if (thumbnailTexture.image instanceof ImageBitmap) {
            try {
              const canvas = document.createElement('canvas');
              const ctx = canvas.getContext('2d');
              canvas.width = thumbnailTexture.image.width;
              canvas.height = thumbnailTexture.image.height;
              ctx.drawImage(thumbnailTexture.image, 0, 0);
              thumbnailUrl = canvas.toDataURL();
              vrmExportDbg('🔍 Converted thumbnail ImageBitmap to data URL');
            } catch (error) {
              vrmExportDbg('❌ Failed to convert thumbnail ImageBitmap:', error);
            }
          }
          if (thumbnailUrl) {
            extractedMetadata.thumbnail = thumbnailUrl;
            vrmExportDbg('🔍 Set thumbnail from texture:', thumbnailUrl);
          }
        }
        
        sceneManager.currentVRM.scene.traverse((child) => {
          if (child.isMesh && child.material) {
            vrmExportDbg('🔍 Found mesh with material:', child.name, child.material.name);
            // Handle single material
            if (child.material.map) {
              const texture = child.material.map;
              vrmExportDbg('🔍 Found main texture:', texture);
              vrmExportDbg('🔍 Texture image:', texture.image);
              vrmExportDbg('🔍 Texture source:', texture.source);
              
              // Handle different texture types
              let imageUrl = null;
              if (texture.image?.src) {
                // Regular Image object
                imageUrl = texture.image.src;
              } else if (texture.image instanceof ImageBitmap) {
                // ImageBitmap - convert to data URL
                try {
                  const canvas = document.createElement('canvas');
                  const ctx = canvas.getContext('2d');
                  canvas.width = texture.image.width;
                  canvas.height = texture.image.height;
                  ctx.drawImage(texture.image, 0, 0);
                  imageUrl = canvas.toDataURL();
                  vrmExportDbg('🔍 Converted ImageBitmap to data URL');
                } catch (error) {
                  vrmExportDbg('❌ Failed to convert ImageBitmap:', error);
                }
              } else if (texture.source?.data?.image?.src) {
                // Alternative source path
                imageUrl = texture.source.data.image.src;
              }
              
              vrmExportDbg('🔍 Extracted imageUrl:', imageUrl);
              if (imageUrl) {
                textures.push({
                  name: child.material.name || 'Unknown Material',
                  texture: texture,
                  imageUrl: imageUrl,
                  type: 'Main Texture'
                });
                vrmExportDbg('✅ Added main texture:', child.material.name);
              }
            }
            if (child.material.normalMap) {
              const texture = child.material.normalMap;
              let imageUrl = null;
              if (texture.image?.src) {
                imageUrl = texture.image.src;
              } else if (texture.image instanceof ImageBitmap) {
                try {
                  const canvas = document.createElement('canvas');
                  const ctx = canvas.getContext('2d');
                  canvas.width = texture.image.width;
                  canvas.height = texture.image.height;
                  ctx.drawImage(texture.image, 0, 0);
                  imageUrl = canvas.toDataURL();
                } catch (error) {
                  vrmExportDbg('❌ Failed to convert normal map ImageBitmap:', error);
                }
              } else if (texture.source?.data?.image?.src) {
                imageUrl = texture.source.data.image.src;
              }
              
              if (imageUrl) {
                textures.push({
                  name: (child.material.name || 'Unknown Material') + ' Normal',
                  texture: texture,
                  imageUrl: imageUrl,
                  type: 'Normal Map'
                });
              }
            }
            if (child.material.roughnessMap) {
              const texture = child.material.roughnessMap;
              let imageUrl = null;
              if (texture.image?.src) {
                imageUrl = texture.image.src;
              } else if (texture.image instanceof ImageBitmap) {
                try {
                  const canvas = document.createElement('canvas');
                  const ctx = canvas.getContext('2d');
                  canvas.width = texture.image.width;
                  canvas.height = texture.image.height;
                  ctx.drawImage(texture.image, 0, 0);
                  imageUrl = canvas.toDataURL();
                } catch (error) {
                  vrmExportDbg('❌ Failed to convert roughness map ImageBitmap:', error);
                }
              } else if (texture.source?.data?.image?.src) {
                imageUrl = texture.source.data.image.src;
              }
              
              if (imageUrl) {
                textures.push({
                  name: (child.material.name || 'Unknown Material') + ' Roughness',
                  texture: texture,
                  imageUrl: imageUrl,
                  type: 'Roughness Map'
                });
              }
            }
          }
        });
        
        extractedMetadata.textures = textures;
        vrmExportDbg('🖼️ Found VRM textures:', textures.length, textures);
      }
      
      vrmExportDbg('🔍 Extracted thumbnail value:', extractedMetadata.thumbnail);
      vrmExportDbg('🔍 Thumbnail type:', typeof extractedMetadata.thumbnail);
      vrmExportDbg('🔍 Thumbnail length:', extractedMetadata.thumbnail?.length);
      vrmExportDbg('🔍 Final extractedMetadata:', extractedMetadata);
      
      setVrmMetadata(extractedMetadata);
      
      // Update export options with VRM metadata
      setExportOptions(prev => ({
        ...prev,
        title: extractedMetadata.title,
        author: extractedMetadata.author,
        version: extractedMetadata.version,
        allowedUserName: extractedMetadata.allowedUserName,
        commercialUssageName: extractedMetadata.commercialUssageName,
        vrmVersion: extractedMetadata.metaVersion
      }));
    }; // End of extractMetadataAsync
    
    // Call the async function
    extractMetadataAsync().catch(error => {
      console.error('❌ Error extracting VRM metadata:', error);
      setVrmMetadata(null);
    });
    } else {
      vrmExportDbg('🔍 VRM metadata extraction skipped - conditions not met');
      vrmExportDbg('🔍 sceneManager exists:', !!sceneManager);
      vrmExportDbg('🔍 currentVRM exists:', !!sceneManager?.currentVRM);
      vrmExportDbg('🔍 currentVRM.meta exists:', !!sceneManager?.currentVRM?.meta);
      setVrmMetadata(null);
    }
  }, [sceneManager?.currentVRM]);

  const handleExport = async () => {
    vrmExportDbg('🚀 Avatar Export - Starting export process...');
    // OPTIMIZED: Use characterManager.downloadVRM() which uses the optimized atlas path
    // This ensures texture atlas is enabled and uses VRMExporterv0 for compatibility
    
    const modelToExport = sceneManager?.currentVRM?.scene || currentModel;
    
    vrmExportDbg('🔄 Avatar Export Debug:', {
      hasSceneManager: !!sceneManager,
      hasCharacterManager: !!characterManager,
      hasCurrentVRM: !!sceneManager?.currentVRM,
      hasCurrentVRMScene: !!sceneManager?.currentVRM?.scene,
      hasCurrentModel: !!currentModel,
      modelToExport: modelToExport,
      modelType: modelToExport?.type,
      modelChildren: modelToExport?.children?.length
    });
    
    if (!modelToExport) {
      console.error('❌ Avatar Export - No model to export');
      alert('No model to export');
      return;
    }

    // Check if characterManager is available and has avatar data
    if (!characterManager || !characterManager.avatar) {
      console.warn('⚠️ characterManager not available, falling back to VRMExporter');
      // Fallback to old method if characterManager not available
    try {
      setIsExporting(true);
      const metadata = {
        title: exportOptions.title,
        author: exportOptions.author,
        version: exportOptions.version,
        allowedUserName: exportOptions.allowedUserName,
        commercialUssageName: exportOptions.commercialUssageName
      };
      const result = await vrmExporter.exportToVRM(modelToExport, {
        filename: exportOptions.filename,
        vrmVersion: exportOptions.vrmVersion,
        metadata,
          optimize: exportOptions.optimize,
          useTextureAtlas: true,  // OPTIMIZED: Enable atlas in fallback
          atlasSize: 2048  // OPTIMIZED: Use optimized atlas size
        });
        alert(`Avatar exported successfully as ${result.filename}`);
      } catch (error) {
        console.error('VRM export failed:', error);
        alert(`Avatar export failed: ${error.message}`);
      } finally {
        setIsExporting(false);
      }
      return;
    }

    try {
      setIsExporting(true);
      
      // OPTIMIZED: Use downloadVRMWithAvatar directly with the correct model from sceneManager
      // - Texture atlas enabled by default
      // - VRMExporterv0 for compatibility
      // - Automatic screenshot/thumbnail generation
      // - Optimized atlas sizes (2048/1024)
      
      // Determine shader type and set atlas options accordingly
      // Standard shader supports ORM textures, Toon (MToon) does not
      const useStandardShader = exportOptions.shaderType === 'standard';
      
      const exportOptions_optimized = {
        vrmMeta: {
          title: exportOptions.title,
          author: exportOptions.author,
          version: exportOptions.version,
          allowedUserName: exportOptions.allowedUserName,
          commercialUssageName: exportOptions.commercialUssageName
        },
        // OPTIMIZED: These options ensure atlas is enabled
        createTextureAtlas: true,
        mergeAppliedMorphs: true,
        // FIX: Set atlas type based on shader selection
        // Standard shader = exportStdAtlas: true (supports ORM textures)
        // Toon shader = exportMtoonAtlas: true (no ORM textures)
        exportMtoonAtlas: !useStandardShader,  // Use MToon atlas only for toon shader
        exportStdAtlas: useStandardShader,     // Use standard atlas for standard shader (supports ORM)
        mToonAtlasSize: 2048,
        mToonAtlasSizeTransp: 1024,
        stdAtlasSize: 2048,
        stdAtlasSizeTransp: 1024,
        // Honor Avatar Export dropdown (was hard-coded to VRM 0.0)
        vrmVersion: exportOptions.vrmVersion,
        isVrm0: exportOptions.vrmVersion === '0.0',
        outputVRM0: exportOptions.vrmVersion === '0.0',
        // Re-export of loaded VRM: preserve authored bind (GitHub / VRMExporter.js guidance)
        vrmBindPassthrough: true,
        skipCoordinateFix: true,
        // Screenshot options with defaults
        screenshotResolution: [512, 512],
        screenshotFaceDistance: 1,
        screenshotFaceOffset: [0, 0, 0],
        screenshotBackground: [0.1, 0.1, 0.1],
        screenshotFOV: 75
      };
      
      vrmExportDbg('🔄 Avatar Export - Shader type:', exportOptions.shaderType, {
        useStandardShader,
        exportMtoonAtlas: exportOptions_optimized.exportMtoonAtlas,
        exportStdAtlas: exportOptions_optimized.exportStdAtlas,
        note: useStandardShader ? 'Standard shader will export ORM textures' : 'Toon shader will not export ORM textures'
      });
      
      vrmExportDbg('🔄 Using optimized VRM export path with texture atlas:', exportOptions_optimized);
      
      // Extract filename without extension
      const filenameWithoutExt = exportOptions.filename.replace(/\.vrm$/i, '');
      
      // Use the model from sceneManager.currentVRM.scene (the actual VRM model)
      // Construct minimal avatar structure from VRM data
      const vrmModel = sceneManager?.currentVRM?.scene || modelToExport;
      let avatarToUse = characterManager?.avatar || {};
      
      // If avatar is empty, construct from VRM
      if (!avatarToUse || Object.keys(avatarToUse).length === 0) {
        const vrmData = sceneManager?.currentVRM;
        if (vrmData) {
          avatarToUse = {
            "CUSTOM": {
              vrm: vrmData,
              model: vrmModel
            }
          };
          vrmExportDbg('✅ Constructed avatar from sceneManager.currentVRM');
        } else {
          // Fallback: create minimal structure
          avatarToUse = {
            "CUSTOM": {
              vrm: {
                meta: exportOptions_optimized.vrmMeta || {},
                humanoid: {},
                materials: [],
                scene: vrmModel
              },
              model: vrmModel
            }
          };
          vrmExportDbg('⚠️ Created minimal avatar structure');
        }
      }
      
      // Import downloadVRMWithAvatar
      const { downloadVRMWithAvatar } = await import('../library/download-utils');
      
      // Focus on face first, then generate screenshot
      try {
        // Step 1: Focus camera on face using sceneManager (for visual feedback)
        if (sceneManager && sceneManager.focusOnFace && vrmModel) {
          vrmExportDbg('🎯 Focusing camera on face...');
          sceneManager.focusOnFace();
          
          // Wait for camera to focus (animation takes ~1 second)
          await new Promise(resolve => setTimeout(resolve, 1200));
          vrmExportDbg('✅ Camera focused on face');
        }
        
        // Step 2: Generate screenshot
        if (characterManager && characterManager._getPortaitScreenshotTexture) {
          // Ensure all required screenshot options are provided
          const screenshotOptions = {
            screenshotResolution: exportOptions_optimized.screenshotResolution || [512, 512],
            screenshotFaceDistance: exportOptions_optimized.screenshotFaceDistance || 1,
            screenshotFaceOffset: exportOptions_optimized.screenshotFaceOffset || [0, 0, 0],
            screenshotBackground: exportOptions_optimized.screenshotBackground || [0.1, 0.1, 0.1],
            screenshotFOV: exportOptions_optimized.screenshotFOV || 75,
            ...exportOptions_optimized
          };
          
          // Temporarily set characterModel to VRM model so _getPortaitScreenshotTexture can find head bone
          const originalCharacterModel = characterManager.characterModel;
          let modelSwapped = false;
          
          // Check if characterModel has SkinnedMesh
          let hasSkinnedMesh = false;
          if (characterManager.characterModel) {
            characterManager.characterModel.traverse((o) => {
              if (o.isSkinnedMesh) {
                hasSkinnedMesh = true;
              }
            });
          }
          
          // If characterModel doesn't have SkinnedMesh, temporarily use VRM model
          if (!hasSkinnedMesh && vrmModel) {
            // Check if VRM model has SkinnedMesh
            vrmModel.traverse((o) => {
              if (o.isSkinnedMesh) {
                hasSkinnedMesh = true;
              }
            });
            
            if (hasSkinnedMesh) {
              // Temporarily swap characterModel to VRM model for screenshot
              characterManager.characterModel = vrmModel;
              modelSwapped = true;
              vrmExportDbg('🔄 Temporarily using VRM model for face-focused screenshot');
            }
          }
          
          if (hasSkinnedMesh) {
            // Use characterManager's screenshot method which focuses on face automatically
            const screenshotTexture = characterManager._getPortaitScreenshotTexture(false, screenshotOptions);
            
            // FIX: Convert THREE.Texture to ImageBitmap format for VRMExporterv0
            // VRMExporterv0 expects: { image: ImageBitmap }
            if (screenshotTexture && screenshotTexture.isTexture) {
              try {
                const imgElement = screenshotTexture.image;
                if (imgElement instanceof ImageBitmap) {
                  if (isCreateImageBitmapSourceReady(imgElement)) {
                    exportOptions_optimized.screenshot = { image: imgElement };
                    vrmExportDbg('✅ Screenshot generated from characterManager (face-focused, ImageBitmap format)');
                  } else {
                    console.warn('⚠️ Screenshot ImageBitmap empty/closed, skipping');
                  }
                } else if (imgElement instanceof HTMLImageElement || imgElement instanceof HTMLCanvasElement) {
                  const bitmap = await safeCreateImageBitmap(imgElement, 'characterManager-html');
                  if (bitmap) {
                    exportOptions_optimized.screenshot = { image: bitmap };
                    vrmExportDbg('✅ Screenshot generated from characterManager (face-focused, converted to ImageBitmap)');
                  }
                } else if (screenshotTexture.image) {
                  const canvas = document.createElement('canvas');
                  canvas.width = screenshotTexture.image?.width || 512;
                  canvas.height = screenshotTexture.image?.height || 512;
                  if (canvas.width > 0 && canvas.height > 0) {
                    try {
                      const ctx = canvas.getContext('2d');
                      ctx.drawImage(screenshotTexture.image, 0, 0);
                      const bitmap = await safeCreateImageBitmap(canvas, 'characterManager-canvas');
                      if (bitmap) {
                        exportOptions_optimized.screenshot = { image: bitmap };
                        vrmExportDbg('✅ Screenshot generated from characterManager (face-focused, via canvas conversion)');
                      }
                    } catch (drawErr) {
                      console.warn('⚠️ Screenshot canvas draw/convert failed, skipping:', drawErr?.message || drawErr);
                    }
                  } else {
                    console.warn('⚠️ Screenshot canvas has zero size, skipping');
                  }
                } else {
                  console.warn('⚠️ Screenshot texture has no image, skipping screenshot');
                }
              } catch (error) {
                console.warn('⚠️ Failed to convert screenshot texture to ImageBitmap, skipping:', error?.message || error);
              }
            } else if (screenshotTexture && screenshotTexture.image instanceof ImageBitmap) {
              if (isCreateImageBitmapSourceReady(screenshotTexture.image)) {
                exportOptions_optimized.screenshot = { image: screenshotTexture.image };
                vrmExportDbg('✅ Screenshot already in correct format (ImageBitmap)');
              } else {
                console.warn('⚠️ Screenshot ImageBitmap empty/closed (alt path), skipping');
              }
            } else {
              console.warn('⚠️ Screenshot texture format not recognized:', screenshotTexture);
            }
            
            // Restore original characterModel if we swapped it
            if (modelSwapped) {
              characterManager.characterModel = originalCharacterModel;
            }
          } else {
            // Fallback: Use sceneManager's renderer to create screenshot
            if (sceneManager && sceneManager.renderer && sceneManager.camera) {
              vrmExportDbg('📸 Generating screenshot using sceneManager renderer...');
              const width = screenshotOptions.screenshotResolution[0];
              const height = screenshotOptions.screenshotResolution[1];
              
              // Render the scene
              sceneManager.renderer.render(sceneManager.scene, sceneManager.camera);
              
              // Get screenshot as data URL
              const canvas = sceneManager.renderer.domElement;
              const dataURL = canvas.toDataURL('image/png');
              
              // Convert data URL to ImageBitmap for VRMExporterv0
              const img = new Image();
              img.src = dataURL;
              await new Promise((resolve) => {
                img.onload = async () => {
                  const bitmap = await safeCreateImageBitmap(img, 'sceneManager-renderer');
                  if (bitmap) {
                    exportOptions_optimized.screenshot = { image: bitmap };
                    vrmExportDbg('✅ Screenshot generated from sceneManager (face-focused)');
                  }
                  resolve();
                };
                img.onerror = () => {
                  console.warn('⚠️ sceneManager screenshot image failed to load, skipping');
                  resolve();
                };
              });
            } else {
              console.warn('⚠️ Cannot generate screenshot: missing renderer or camera');
            }
          }
        } else {
          // Fallback: Use sceneManager's renderer directly
          if (sceneManager && sceneManager.renderer && sceneManager.camera) {
            vrmExportDbg('📸 Generating screenshot using sceneManager renderer (fallback)...');
            const width = exportOptions_optimized.screenshotResolution?.[0] || 512;
            const height = exportOptions_optimized.screenshotResolution?.[1] || 512;
            
            // Render the scene
            sceneManager.renderer.render(sceneManager.scene, sceneManager.camera);
            
            // Get screenshot as data URL
            const canvas = sceneManager.renderer.domElement;
            const dataURL = canvas.toDataURL('image/png');
            
            // Convert data URL to ImageBitmap for VRMExporterv0
            const img = new Image();
            img.src = dataURL;
            await new Promise((resolve) => {
              img.onload = async () => {
                const bitmap = await safeCreateImageBitmap(img, 'sceneManager-fallback');
                if (bitmap) {
                  exportOptions_optimized.screenshot = { image: bitmap };
                  vrmExportDbg('✅ Screenshot generated from sceneManager (face-focused, fallback)');
                }
                resolve();
              };
              img.onerror = () => {
                console.warn('⚠️ sceneManager fallback screenshot image failed to load, skipping');
                resolve();
              };
            });
          } else {
            console.warn('⚠️ characterManager or sceneManager not available, skipping screenshot');
          }
        }
      } catch (screenshotError) {
        console.warn('⚠️ Failed to generate screenshot, continuing without it:', screenshotError);
        // Continue without screenshot - it's optional
      }
      
      // FIX: Verify screenshot is set before export
      vrmExportDbg('🔍 Final exportOptions_optimized.screenshot before export:', {
        exists: !!exportOptions_optimized.screenshot,
        hasImage: !!exportOptions_optimized.screenshot?.image,
        imageType: exportOptions_optimized.screenshot?.image?.constructor?.name,
        imageWidth: exportOptions_optimized.screenshot?.image?.width,
        imageHeight: exportOptions_optimized.screenshot?.image?.height
      });
      
      vrmExportDbg('🚀 Avatar Export - Calling downloadVRMWithAvatar...');
      await downloadVRMWithAvatar(vrmModel, avatarToUse, filenameWithoutExt, exportOptions_optimized);
      vrmExportDbg('✅ Avatar Export - downloadVRMWithAvatar completed successfully');
      
      // Show success message
      alert(`Avatar exported successfully as ${exportOptions.filename}\n✅ Texture atlas enabled\n✅ Optimized file size`);
    } catch (error) {
      console.error('VRM export failed:', error);
      alert(`Avatar export failed: ${error.message}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleOptionChange = (option, value) => {
    setExportOptions(prev => ({
      ...prev,
      [option]: value
    }));
  };

  const handleFilenameChange = (e) => {
    const input = e.target;
    const cursorPosition = input.selectionStart;
    const filename = e.target.value;
    
    // Find the position of the last period
    const lastPeriodIndex = filename.lastIndexOf('.');
    
    // If there's a period and cursor is after it, prevent the change
    if (lastPeriodIndex !== -1 && cursorPosition > lastPeriodIndex) {
      // Reset to previous value to prevent editing past the period
      input.value = exportOptions.filename;
      input.setSelectionRange(cursorPosition, cursorPosition);
      return;
    }
    
    // Ensure filename ends with .vrm
    let newFilename = filename;
    if (!filename.endsWith('.vrm')) {
      newFilename = filename + '.vrm';
    }
    
    setExportOptions(prev => ({
      ...prev,
      filename: newFilename
    }));
  };

  const handleFilenameKeyDown = (e) => {
    const input = e.target;
    const cursorPosition = input.selectionStart;
    const filename = input.value;
    const lastPeriodIndex = filename.lastIndexOf('.');
    
    // Prevent cursor movement past the period
    if (lastPeriodIndex !== -1 && cursorPosition > lastPeriodIndex) {
      if (e.key === 'ArrowRight' || e.key === 'End') {
        e.preventDefault();
        input.setSelectionRange(lastPeriodIndex, lastPeriodIndex);
      }
    }
  };

  vrmExportDbg('🔍 VRMExport component rendering');
  vrmExportDbg('🔍 sceneManager in render:', sceneManager);
  vrmExportDbg('🔍 currentModel in render:', currentModel);
  vrmExportDbg('🔍 sceneManager.currentVRM in render:', sceneManager?.currentVRM);
  vrmExportDbg('🔍 sceneManager.currentVRM.meta in render:', sceneManager?.currentVRM?.meta);
  vrmExportDbg('🔍 vrmMetadata state:', vrmMetadata);
  
  return (
    <div className="vrm-export">
      <div className="card">
        <div className="card-header" ref={cardHeaderRef}>
          <button 
            onClick={() => {
              const newExpanded = !isExpanded;
              setIsExpanded(newExpanded);
              // Auto-scroll header into view when expanding
              if (newExpanded && cardHeaderRef.current) {
                setTimeout(() => {
                  cardHeaderRef.current?.scrollIntoView({ 
                    behavior: 'smooth', 
                    block: 'start',
                    inline: 'nearest'
                  });
                }, 0);
              }
            }}
            className="expand-icon-button"
            title={isExpanded ? "Collapse Avatar Export" : "Expand Avatar Export"}
          >
            {isExpanded ? '▼' : '▶'}
          </button>
          <h3 className="card-title">Avatar Export</h3>
        </div>
        
        {isExpanded && (
          <div className="export-content">
          {!currentModel ? (
            <div className="no-model">
              <p>No model loaded</p>
              <p className="text-sm text-gray-400">
                Load a model first to export it as an avatar
              </p>
            </div>
          ) : (
            <div className="export-options">
              <div className="option-group">
                <label className="block mb-1">Filename:</label>
                <input
                  type="text"
                  value={exportOptions.filename}
                  onChange={handleFilenameChange}
                  onKeyDown={handleFilenameKeyDown}
                  className="input w-full"
                  placeholder="my-avatar"
                />
              </div>

              <div className="option-group">
                <label className="block mb-1">Avatar format:</label>
                <select
                  value={exportOptions.vrmVersion}
                  onChange={(e) => handleOptionChange('vrmVersion', e.target.value)}
                  className="input w-full"
                >
                  <option value="0.0">VRM 0.0</option>
                  <option value="1.0">VRM 1.0</option>
                </select>
              </div>

              <div className="option-group">
                <label className="block mb-1">Title:</label>
                <input
                  type="text"
                  value={exportOptions.title}
                  onChange={(e) => handleOptionChange('title', e.target.value)}
                  className="input w-full"
                  placeholder="Model Title"
                />
              </div>

              <div className="option-group">
                <label className="block mb-1">Author:</label>
                <input
                  type="text"
                  value={exportOptions.author}
                  onChange={(e) => handleOptionChange('author', e.target.value)}
                  className="input w-full"
                  placeholder="Author Name"
                />
              </div>

              <div className="option-group">
                <label className="block mb-1">Usage Rights:</label>
                <select
                  value={exportOptions.allowedUserName}
                  onChange={(e) => handleOptionChange('allowedUserName', e.target.value)}
                  className="input w-full"
                >
                  <option value="Everyone">Everyone</option>
                  <option value="ExplicitlyLicensedPerson">Explicitly Licensed Person</option>
                  <option value="OnlyAuthor">Only Author</option>
                </select>
              </div>

              <div className="option-group">
                <label className="block mb-1">Commercial Usage:</label>
                <select
                  value={exportOptions.commercialUssageName}
                  onChange={(e) => handleOptionChange('commercialUssageName', e.target.value)}
                  className="input w-full"
                >
                  <option value="Allow">Allow</option>
                  <option value="Disallow">Disallow</option>
                </select>
              </div>

              <div className="option-group">
                <label className="block mb-1">Shader Type:</label>
                <select
                  value={exportOptions.shaderType}
                  onChange={(e) => handleOptionChange('shaderType', e.target.value)}
                  className="input w-full"
                >
                  <option value="standard">Standard (PBR with ORM textures)</option>
                  <option value="toon">Toon (MToon - no ORM textures)</option>
                </select>
                <p className="text-xs text-gray-400 mt-1">
                  Standard shader supports ORM (Occlusion/Roughness/Metalness) textures. Toon shader is optimized for anime-style rendering.
                </p>
              </div>

              <div className="option-group">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={exportOptions.optimize}
                    onChange={(e) => handleOptionChange('optimize', e.target.checked)}
                  />
                  <span>Optimize model</span>
                </label>
                <p className="text-xs text-gray-400 mt-1">
                  Merge geometries and optimize materials
                </p>
              </div>

              <div className="option-group">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={exportOptions.includeHumanoidBones}
                    onChange={(e) => handleOptionChange('includeHumanoidBones', e.target.checked)}
                  />
                  <span>Include humanoid bones</span>
                </label>
                <p className="text-xs text-gray-400 mt-1">
                  Add standard VRM humanoid bone structure
                </p>
              </div>

              <div className="option-group">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={exportOptions.includeExpressions}
                    onChange={(e) => handleOptionChange('includeExpressions', e.target.checked)}
                  />
                  <span>Include expressions</span>
                </label>
                <p className="text-xs text-gray-400 mt-1">
                  Add basic VRM expression blend shapes
                </p>
              </div>

              {/* VRM Metadata Display */}
              {vrmMetadata && (
                <div className="vrm-metadata-section">
                  {vrmExportDbg('🔍 VRM Metadata Debug:', vrmMetadata)}
                  {vrmExportDbg('🔍 VRM Textures Debug:', vrmMetadata.textures)}
                  <h4 className="text-lg font-semibold mb-3 text-blue-600">📋 Avatar metadata (from imported avatar)</h4>
                  <div className="metadata-grid">
                    <div className="metadata-item">
                      <label className="metadata-label">Title:</label>
                      <span className="metadata-value">{vrmMetadata.title}</span>
                    </div>
                    <div className="metadata-item">
                      <label className="metadata-label">Author:</label>
                      <span className="metadata-value">{vrmMetadata.author}</span>
                    </div>
                    <div className="metadata-item">
                      <label className="metadata-label">Version:</label>
                      <span className="metadata-value">{vrmMetadata.version}</span>
                    </div>
                    <div className="metadata-item">
                      <label className="metadata-label">Avatar format:</label>
                      <span className="metadata-value">{vrmMetadata.metaVersion}</span>
                    </div>
                    {vrmMetadata.contactInformation && (
                      <div className="metadata-item">
                        <label className="metadata-label">Contact:</label>
                        <span className="metadata-value">{vrmMetadata.contactInformation}</span>
                      </div>
                    )}
                    {vrmMetadata.reference && (
                      <div className="metadata-item">
                        <label className="metadata-label">Reference:</label>
                        <span className="metadata-value">{vrmMetadata.reference}</span>
                      </div>
                    )}
                    <div className="metadata-item">
                      <label className="metadata-label">Allowed User:</label>
                      <span className="metadata-value">{vrmMetadata.allowedUserName}</span>
                    </div>
                    <div className="metadata-item">
                      <label className="metadata-label">Commercial Usage:</label>
                      <span className="metadata-value">{vrmMetadata.commercialUssageName}</span>
                    </div>
                    <div className="metadata-item">
                      <label className="metadata-label">Violent Usage:</label>
                      <span className="metadata-value">{vrmMetadata.violentUssageName}</span>
                    </div>
                    <div className="metadata-item">
                      <label className="metadata-label">Sexual Usage:</label>
                      <span className="metadata-value">{vrmMetadata.sexualUssageName}</span>
                    </div>
                    {vrmMetadata.licenseUrl && (
                      <div className="metadata-item">
                        <label className="metadata-label">License URL:</label>
                        <span className="metadata-value">
                          <a href={vrmMetadata.licenseUrl} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">
                            {vrmMetadata.licenseUrl}
                          </a>
                        </span>
                      </div>
                    )}
                    {vrmMetadata.otherPermissionUrl && (
                      <div className="metadata-item">
                        <label className="metadata-label">Other Permission URL:</label>
                        <span className="metadata-value">
                          <a href={vrmMetadata.otherPermissionUrl} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">
                            {vrmMetadata.otherPermissionUrl}
                          </a>
                        </span>
                      </div>
                    )}
                    {vrmMetadata.otherLicenseUrl && (
                      <div className="metadata-item">
                        <label className="metadata-label">Other License URL:</label>
                        <span className="metadata-value">
                          <a href={vrmMetadata.otherLicenseUrl} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">
                            {vrmMetadata.otherLicenseUrl}
                          </a>
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Avatar thumbnail/Preview Image Display */}
                  {vrmExportDbg('🔍 Checking thumbnail display - vrmMetadata.thumbnail:', vrmMetadata.thumbnail)}
                  {vrmExportDbg('🔍 Thumbnail exists:', !!vrmMetadata.thumbnail)}
                  {vrmExportDbg('🔍 Thumbnail type:', typeof vrmMetadata.thumbnail)}
                  {vrmMetadata.thumbnail && (
                    <div style={{ marginTop: '20px', padding: '16px', background: '#2a2a2a', borderRadius: '8px', border: '1px solid #444' }}>
                      <h5 className="text-md font-semibold mb-2 text-purple-600">🖼️ Avatar thumbnail/Preview</h5>
                      <div style={{ position: 'relative', width: '100%', maxWidth: '300px', margin: '0 auto' }}>
                        <img 
                          src={vrmMetadata.thumbnail} 
                          alt="Avatar thumbnail"
                          style={{ width: '100%', height: 'auto', borderRadius: '8px', border: '2px solid #555', objectFit: 'cover' }}
                          onError={(e) => {
                            vrmExportDbg('❌ Failed to load VRM thumbnail:', vrmMetadata.thumbnail);
                            vrmExportDbg('❌ Thumbnail URL:', vrmMetadata.thumbnail);
                            vrmExportDbg('❌ Thumbnail URL length:', vrmMetadata.thumbnail?.length);
                            vrmExportDbg('❌ Thumbnail URL type:', typeof vrmMetadata.thumbnail);
                            e.target.style.display = 'none';
                            e.target.nextSibling.style.display = 'block';
                          }}
                          onLoad={(e) => {
                            vrmExportDbg('✅ Successfully loaded VRM thumbnail');
                            vrmExportDbg('✅ Thumbnail URL:', vrmMetadata.thumbnail);
                            vrmExportDbg('✅ Thumbnail dimensions:', e.target.naturalWidth, 'x', e.target.naturalHeight);
                          }}
                        />
                        <div style={{ display: 'none', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', height: '200px', background: '#2a2a2a', border: '2px dashed #555', borderRadius: '8px' }}>
                          <div style={{ fontSize: '48px', marginBottom: '16px', color: '#888' }}>🖼️</div>
                          <div style={{ fontSize: '14px', color: '#888', textAlign: 'center' }}>Avatar thumbnail</div>
                        </div>
                      </div>
                    </div>
                  )}
                  {!vrmMetadata.thumbnail && (
                    <div style={{ marginTop: '20px', padding: '16px', background: '#2a2a2a', borderRadius: '8px', border: '1px solid #444' }}>
                      <h5 className="text-md font-semibold mb-2 text-gray-400">🖼️ No Avatar thumbnail Found</h5>
                      <p style={{ color: '#888', fontSize: '14px' }}>No thumbnail image was found in the avatar metadata.</p>
                    </div>
                  )}

                  {/* VRM Image/Texture Display */}
                  {vrmMetadata.textures && vrmMetadata.textures.length > 0 && (
                    <div className="vrm-images-section">
                      <div className="flex items-center mb-2">
                        <button 
                          onClick={() => setIsImagesExpanded(!isImagesExpanded)}
                          className="expand-icon-button mr-2"
                          title={isImagesExpanded ? "Collapse Images" : "Expand Images"}
                        >
                          {isImagesExpanded ? '▼' : '▶'}
                        </button>
                        <h5 className="text-md font-semibold text-green-600">🖼️ VRM Images & Textures ({vrmMetadata.textures.length} found)</h5>
                      </div>
                      {isImagesExpanded && (
                        <div className="images-grid">
                        {vrmMetadata.textures.map((textureInfo, index) => (
                          <div key={index} className="texture-item">
                            <div className="texture-preview">
                              <img 
                                src={textureInfo.imageUrl} 
                                alt={textureInfo.name}
                                className="texture-image"
                                onError={(e) => {
                                  vrmExportDbg('❌ Failed to load texture image:', textureInfo.name);
                                  vrmExportDbg('❌ Image URL:', textureInfo.imageUrl);
                                  vrmExportDbg('❌ Image URL length:', textureInfo.imageUrl?.length);
                                  vrmExportDbg('❌ Image URL type:', typeof textureInfo.imageUrl);
                                  e.target.style.display = 'none';
                                  e.target.nextSibling.style.display = 'block';
                                }}
                                onLoad={(e) => {
                                  vrmExportDbg('✅ Successfully loaded texture image:', textureInfo.name);
                                  vrmExportDbg('✅ Image URL:', textureInfo.imageUrl);
                                  vrmExportDbg('✅ Image dimensions:', e.target.naturalWidth, 'x', e.target.naturalHeight);
                                }}
                              />
                              <div className="texture-placeholder" style={{ display: 'none' }}>
                                <div className="texture-icon">🖼️</div>
                                <div className="texture-name">{textureInfo.name}</div>
                              </div>
                            </div>
                            <div className="texture-info">
                              <div className="texture-name">{textureInfo.name}</div>
                              <div className="texture-type">{textureInfo.type}</div>
                            </div>
                          </div>
                        ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* VRM Texture Index Info */}
                  {vrmMetadata.texture !== -1 && (
                    <div className="texture-index-info">
                      <div className="metadata-item">
                        <label className="metadata-label">Avatar texture index:</label>
                        <span className="metadata-value">{vrmMetadata.texture}</span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="export-actions">
                <button
                  onClick={handleExport}
                  disabled={isExporting}
                  className="btn btn-primary w-full"
                >
                  {isExporting ? (
                    <>
                      <div className="spinner mr-2"></div>
                      Exporting VRM...
                    </>
                  ) : (
                    'Export avatar'
                  )}
                </button>
              </div>
            </div>
          )}
          </div>
        )}
      </div>
    </div>
  );
};

export default VRMExport;
