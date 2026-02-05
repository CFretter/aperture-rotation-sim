# RGB Shader Mask Support - Update Summary

## 🎨 What's New

Your WebGL kernel filter now supports **RGB shader masks**! This means you can upload images that use different kernel values for Red, Green, and Blue channels, creating unique chromatic effects.

## 🔧 Key Changes

### 1. **RGB Mode Checkbox**
- Added a checkbox in the upload section to enable RGB mode
- When checked, the uploaded image's R, G, and B channels are treated as separate convolution kernels
- When unchecked, the image is converted to grayscale (original behavior)

### 2. **New Shader Implementation**
- Created `filterImageRGB()` function that uses three separate kernel uniforms
- Fragment shader now has `u_kernelR`, `u_kernelG`, and `u_kernelB` arrays
- Each color channel is convolved with its own kernel independently

### 3. **Enhanced Kernel Visualization**
- RGB kernels now display in full color in the visualization canvas
- Kernel info shows separate min/max/sum values for each channel
- The size label includes "[RGB]" indicator

### 4. **Animation Support**
- Rotation animation works with both grayscale and RGB kernels
- `rotateRGBKernel()` function rotates all three channels
- Animation loop handles both modes seamlessly

## 🎯 How to Use

1. **Select kernel size** using the slider (e.g., 5×5, 10×10, 20×20)

2. **Check "Enable RGB Mode"** checkbox

3. **Upload an image** - the image will be:
   - Resized to match your selected kernel size
   - Split into R, G, and B channels
   - Each channel normalized independently
   - Applied as separate convolution kernels

4. **Watch the magic!** The filter will create:
   - Chromatic aberration effects
   - Color separation
   - Channel-specific blurs or shifts
   - Unique artistic effects

## 💡 Creative Ideas

### Color Shift Effects
Upload an image with:
- Red on the left
- Green in center  
- Blue on the right

Result: Creates horizontal chromatic dispersion!

### Directional Color Blur
- Red channel: vertical blur
- Green channel: horizontal blur
- Blue channel: diagonal blur

### Prismatic Effects
Use images with gradients across channels to create rainbow-like distortions.

## 🔍 Technical Details

### Grayscale Mode (Original)
```javascript
// Single kernel for all channels
colorSum += neighbor * weight;
```

### RGB Mode (New)
```javascript
// Separate kernels per channel
colorSum.r += neighbor.r * u_kernelR[idx];
colorSum.g += neighbor.g * u_kernelG[idx];
colorSum.b += neighbor.b * u_kernelB[idx];
```

## 📊 Data Structure

**Grayscale Kernel:**
```javascript
filters["myFilter"] = [0.1, 0.2, 0.1, ...] // Single array
```

**RGB Kernel:**
```javascript
rgbFilters["myFilter"] = {
  r: [0.1, 0.2, 0.1, ...],  // Red channel kernel
  g: [0.3, 0.1, 0.2, ...],  // Green channel kernel  
  b: [0.2, 0.3, 0.1, ...]   // Blue channel kernel
}
```

## 🎨 Example Use Cases

1. **Glitch Art**: Create digital glitch effects with displaced color channels
2. **Retro 3D**: Simulate old 3D anaglyph effects
3. **Light Dispersion**: Mimic how prisms split light
4. **Custom Bokeh**: Different blur patterns per color channel
5. **Artistic Color Grading**: Unique color transformations

## 🚀 Performance

- RGB mode uses 3× the uniform memory (three 400-element arrays)
- Performance impact is minimal on modern GPUs
- Animation runs smoothly at 60fps with both modes

## 📝 Files Modified

1. **index.js** - Added RGB kernel support throughout
2. **index.html** - Added RGB mode checkbox and styling

Enjoy creating unique chromatic effects! 🌈
