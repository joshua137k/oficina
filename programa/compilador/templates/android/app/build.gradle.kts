plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "appbuilder.shell"
    compileSdk = 34
    buildToolsVersion = "34.0.0"

    defaultConfig {
        applicationId = "{{APP_ID}}"
        minSdk = 29
        targetSdk = 34
        versionCode = {{VERSION_CODE}}
        versionName = "{{VERSION}}"
    }

    signingConfigs {
        create("ab") {
            val ks = System.getenv("AB_KEYSTORE")
            if (ks != null) {
                storeFile = file(ks)
                storePassword = System.getenv("AB_KS_PASS")
                keyAlias = "appbuilder"
                keyPassword = System.getenv("AB_KS_PASS")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("ab")
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
{{EXTRA_DEPS}}
}
