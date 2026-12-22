# Sharp image tools

Use Sharp in MessyDesk to resize, rotate, or convert images, or to edit selected parts of an image. Your original images are not changed.

## Resize, rotate, or flip

- **Resize by width**: Set a width in pixels. The height adjusts in proportion.
- **Resize**: Set a maximum width and height. The image fits within those limits without stretching.
- **Rotate**: Turn the image 90 degrees clockwise, 90 degrees counterclockwise, or 180 degrees.
- **Auto-rotate (OSD)**: Turn a sideways or upside-down page upright. Run orientation detection first, then use its result here.
- **Flip horizontally**: Mirror the image left to right.
- **Flip vertically**: Mirror the image top to bottom.

Neither resize task enlarges an image.

## Blur or change the file format

- **Blur**: Choose a strength from 0 to 100. Higher values make the image blurrier.
- **Convert**: Save the image as JPEG, PNG, or WebP. For JPEG and WebP, you can also set the image quality.

## Work with regions

Use regions drawn in MessyDesk (also called regions of interest, or ROIs) or results from a text segmentation task. With segmentation results, choose whether to work with individual **lines** or larger text **regions**.

- **Extract regions**: Save each region as a separate image. For circles and polygons, choose whether to fill the area outside the shape with white, make it transparent (PNG), or keep the full rectangular crop.
- **Erase regions**: Fill the selected areas with a color. The rest of the image stays unchanged.
- **Erase outside regions**: Keep the selected areas and fill everything outside them with a color.
- **Grayscale regions**: Turn the selected areas to grayscale and leave the rest unchanged.
- **Grayscale outside regions**: Keep the selected areas in color and turn everything outside them to grayscale.

Under **images without ROIs**, choose **All files** (the default) to keep images with no regions unchanged in the output, or **Only files with ROIs** to leave them out.
